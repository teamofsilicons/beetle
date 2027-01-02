// A group's page: its picture, name and what it is about, calling it, its people and who is there now, its link and
// who asks to come in, what was shared and pinned, muting it, who may change what, leaving it and ending it. And the
// page its link opens. Each shows only what the one who looks may do; the server says what that is (`may`).
//
// The shell calls groupPage(does, main, cid) with its ctx and
//   { who(id), look(cid, what, kind), call(group, seen), left(cid, { hidden, title, pfp }), changed(cid) }
// and groupChanged(cid) when Beetle hears that a group changed.
import { api, h, icon, avatar, groupAvatar, menu, toast, oops, modal, confirmBox, spinner, toneOf } from './ui.js';
import { newAvatarSeed } from './create.js';
import { onSwitch } from './whose.js';
import { report, reportLink } from './report.js';
import { aiMark } from './trust-parts.js';
import { picker, busy, isBusy, copy, face, saying } from './social.js';

const enc = encodeURIComponent;
const FIRST = 8;                            // people shown before "Show all"
const MANY = 12;                            // more than this, and they can be searched

// "1 person", "5 people", "3 people, 2 silicons". `count` is the server's; a host from before it counts nobody, and
// then the people are counted here the same way.
export function countWords(info) {
  const c = info?.count || countOf(info?.members);
  const people = c.people ? `${c.people} ${c.people === 1 ? 'person' : 'people'}` : '';
  const silicons = c.silicons ? `${c.silicons} ${c.silicons === 1 ? 'silicon' : 'silicons'}` : '';
  return [people, silicons].filter(Boolean).join(', ') || 'Nobody';
}
const countOf = (members) => {
  const all = (members || []).filter((m) => !m.pending && !m.deleted && !m.legacy);
  const silicons = all.filter((m) => m.kind === 'silicon' || /^si:/.test(m.id)).length;
  return { all: all.length, people: all.length - silicons, silicons };
};

let open = null;                            // the group whose page is on screen: { cid, again() }
onSwitch(() => { open = null; });
export function groupChanged(cid) { if (open?.cid === cid) open.again(); }

// ---------- the page ----------

export async function groupPage(does, main, cid) {
  const url = `/api/chats/${enc(cid)}`;
  const key = `c:${cid}`;
  document.title = 'Group · Beetle';
  let on = true;
  let info = null;
  let link = null;                          // its link and who asks to come in, for who may add people
  let added = false;                        // silicons added something to this chat's look
  let recent = [];                          // the last pictures shared
  const here = new Map();                   // id -> { id, doing? }
  const ui = { all: false, q: '' };         // what the one who looks opened, kept when the page is drawn again
  const head = h('div', { class: 'group-head' });
  const body = h('div', { class: 'group-body' });
  const back = h('button', { class: 'btn ghost sm group-back', type: 'button', onclick: () => does.go(`#/c/${enc(cid)}`) }, icon('caret-left'), 'Back to chat');
  const area = h('div', { class: 'page-in group', 'aria-busy': 'true' }, back, head, body);
  main.replaceChildren(h('div', { class: 'page group-page' }, area));
  const slow = setTimeout(() => { if (on && !info) body.replaceChildren(spinner()); }, 160);

  const me = { cid, again: () => { clearTimeout(soon); soon = setTimeout(read, 150); } };
  let soon = 0;
  open = me;
  const tick = setInterval(() => { if (!document.hidden) lookWho(); }, 30000);
  does.onLeave?.(() => { on = false; clearTimeout(slow); clearTimeout(soon); clearInterval(tick); if (open === me) open = null; });

  async function read() {
    try { took(await api(url)); } catch (e) {
      if (!on) return;
      if (info && e.status !== 403 && e.status !== 404) return;                     // what is on screen still holds
      head.replaceChildren();
      body.replaceChildren(h('div', { class: 'group-none' }, h('p', {}, e.status === 403 || e.status === 404 ? 'You’re not in this group.' : saying(e)),
        h('button', { class: 'btn', type: 'button', onclick: () => (e.status === 403 || e.status === 404 ? does.go('#/') : read()) }, e.status === 403 || e.status === 404 ? 'Back' : 'Try again')));
      info = null;
      return;
    }
    if (info?.may?.invite) api(`${url}/link`).then((l) => { if (on) { link = l; drawLink(); drawAsks(); } }, () => {});
  }
  const lookWho = () => api(`${url}/here`).then((r) => { if (!on) return; here.clear(); for (const p of r?.items || []) here.set(p.id, p); drawCount(); drawPeople(); }, () => {});
  function took(next) {
    if (!on || !next?.id) return;
    info = next;
    if (!info.may?.invite) link = null;
    document.title = `${info.title} · Beetle`;
    area.removeAttribute('aria-busy');
    draw();
  }
  // One change at a time: the button that asked for it shows it, then the page is drawn from the answer.
  let running = false;
  async function change(btn, work, ok = '') {
    if (running) return false;
    running = true;
    try {
      const next = await (btn ? busy(btn, work) : work());
      if (next?.left) { does.left(cid, { title: info.title }); return true; }
      took(next);
      does.changed(cid);
      if (ok) toast(ok, 'good');
      return true;
    } catch (e) { oops(e); return false; } finally { running = false; }
  }
  const label = (words, ...more) => h('div', { class: 'group-label' }, h('h2', {}, words), ...more);
  const row = (ic, words, { detail = '', end = null, danger = false, run, tone = '' } = {}) => h(run ? 'button' : 'div', { class: `item group-row${danger ? ' danger' : ''}`, type: run ? 'button' : null, onclick: run || null },
    h('span', { class: 'group-ic', 'data-tone': tone || null }, icon(ic)), h('span', { class: 'grow' }, h('b', {}, words), detail ? h('p', {}, detail) : null), end || (run && !danger ? icon('caret-right', 'group-go') : null));
  const toggle = (now, words, run) => {
    const box = h('input', { type: 'checkbox', role: 'switch', 'aria-label': words, checked: !!now });
    box.addEventListener('change', () => run(box.checked, box));
    return h('span', { class: 'switch' }, box, h('i', {}));
  };

  // ---------- who it is ----------
  const count = h('p', { class: 'group-count', 'aria-live': 'polite' });
  function drawCount() {
    const n = here.size;
    count.replaceChildren(countWords(info), n > 1 ? h('span', { class: 'group-now' }, h('i', {}), `${n} here now`) : null);
  }
  function drawHead() {
    if (head.contains(document.activeElement) && document.activeElement.matches('.group-type')) { drawCount(); return; }   // being typed in
    const pic = groupAvatar({ id: cid, title: info.title, pfp: info.pfp }, 'group-pic');
    const may = info.may || {};
    const change1 = may.picture ? h('button', { 'data-count': 'group.picture', class: 'group-pic-btn', type: 'button', title: 'Change the picture', 'aria-label': 'Change the picture' }, pic, h('span', { class: 'group-pic-edit', 'aria-hidden': 'true' }, icon('camera', 'fill'))) : pic;
    if (may.picture) change1.addEventListener('click', async () => { const next = await pictureDialog({ cid, url, info }); if (next) { took(next); does.changed(cid); toast(next.pfp ? 'Picture changed' : 'Picture removed', 'good'); } });
    const acts = [
      ['phone', 'Call', () => does.call({ id: cid, title: info.title, pfp: info.pfp }, false)],
      ['video-camera', 'Video', () => does.call({ id: cid, title: info.title, pfp: info.pfp }, true)],
      ['magnifying-glass', 'Search', () => does.look(cid, 'search')],
      may.invite ? ['user-plus', 'Add', addPeople] : ['images', 'Shared', () => does.look(cid, 'shared')],
    ];
    head.replaceChildren(change1,
      typed({ tag: 'h1', value: info.title, name: 'Name', most: 120, may: may.name, save: (v) => v && change(null, () => api(url, { method: 'PATCH', body: { title: v } })) }),
      info.may ? typed({ tag: 'p', value: info.description, name: 'Description', empty: 'Add a description', most: 4000, may: may.description, long: true, save: (v) => change(null, () => api(url, { method: 'PATCH', body: { description: v } })) }) : null,
      count,
      h('div', { class: 'group-acts' }, acts.map(([ic, words, run]) => h('button', { class: 'group-act', type: 'button', onclick: run }, icon(ic), words))));
    drawCount();
  }
  // Words that are pressed to be changed in their place: Enter saves, Escape puts back what was there.
  function typed({ tag, value, name, empty = '', most, may, long = false, save }) {
    if (!may) return value ? h(tag, { class: `group-${tag === 'h1' ? 'name' : 'about'}`, dir: 'auto' }, value) : null;
    const box = h(tag, { class: `group-${tag === 'h1' ? 'name' : 'about'}` });
    const words = h('button', { class: `group-edit${value ? '' : ' empty'}`, type: 'button', title: `Change the ${name.toLowerCase()}`, dir: 'auto' }, value || empty, icon('pencil-simple'));
    words.addEventListener('click', () => {
      const input = long ? h('textarea', { class: 'textarea group-type', maxlength: String(most), rows: '3', 'aria-label': name, placeholder: 'What is this group about?' }) : h('input', { class: 'input group-type', type: 'text', maxlength: String(most), 'aria-label': name });
      input.value = value;
      let done = false;
      const end = async (keep) => {
        if (done) return;
        done = true;
        const v = input.value.trim();
        if (!keep || v === value || (!v && !long)) { box.replaceChildren(words); if (!keep) words.focus({ preventScroll: true }); return; }
        words.replaceChildren(v || empty, icon('pencil-simple'));
        words.classList.toggle('empty', !v);
        box.replaceChildren(words);
        if ((await save(v)) === false && on) { words.replaceChildren(value || empty, icon('pencil-simple')); words.classList.toggle('empty', !value); }
      };
      input.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); } else if (e.key === 'Enter' && !(long && e.shiftKey)) { e.preventDefault(); end(true); }
      });
      input.addEventListener('blur', () => end(true));
      box.replaceChildren(input);
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
    box.append(words);
    return box;
  }

  // ---------- its people ----------
  const asks = h('section', { class: 'group-part', hidden: true });
  function drawAsks() {
    const list = link?.requests || [];
    asks.hidden = !list.length;
    asks.replaceChildren(label(`Waiting to join${list.length > 1 ? ` · ${list.length}` : ''}`), h('div', { class: 'list' }, list.map((r) => {
      const say = async (btn, yes) => {
        if (isBusy(btn) || running) return;
        running = true;
        try {
          const next = await busy(btn, () => api(`${url}/requests/${enc(r.id)}/${yes ? 'accept' : 'decline'}`, { method: 'POST', body: {} }));
          if (!on) return;
          link = next;
          if (yes) toast(next.joined ? `${r.who.name} is in the group` : `${r.who.name} is invited`, 'good');
          running = false;
          await read();
          does.changed(cid);
        } catch (e) { oops(e); } finally { running = false; }
      };
      return h('div', { class: 'item' }, face(r.who), h('div', { class: 'grow' }, h('b', {}, r.who.name), h('p', { class: 'mono' }, r.who.id)),
        h('div', { class: 'item-actions' }, h('button', { class: 'btn sm', type: 'button', onclick: (e) => say(e.currentTarget, false) }, 'Decline'), h('button', { class: 'btn sm primary', type: 'button', onclick: (e) => say(e.currentTarget, true) }, 'Accept')));
    })));
  }

  const people = h('section', { class: 'group-part' });
  const found = h('div', { class: 'list' });
  // You first, then owners, then who is there, then the rest by name.
  const sorted = () => info.members.slice().sort((a, b) => (b.me ? 1 : 0) - (a.me ? 1 : 0) || (b.owner ? 1 : 0) - (a.owner ? 1 : 0) || (here.has(b.id) ? 1 : 0) - (here.has(a.id) ? 1 : 0) || a.name.localeCompare(b.name));
  function personRow(m, invited = false) {
    const now = here.get(m.id);
    const pic = h('span', { class: 'group-face' }, face(m), now && !invited ? h('i', { class: 'group-dot', title: 'Here now' }) : null);
    const dots = h('button', { class: 'btn ghost icon sm', type: 'button', title: 'More', 'aria-label': `More about ${m.name}` }, icon('dots-three'));
    const items = invited ? [info.may?.invite || info.may?.manage ? { label: 'Take back the invitation', icon: 'x', danger: true, run: () => take(m, dots, true) } : null] : [
      m.me ? null : { label: m.kind === 'silicon' ? 'About this silicon' : 'About this person', icon: 'user', run: () => does.who(m.id) },
      'sep',
      info.may?.manage && !m.deleted ? (m.owner ? (owners() > 1 ? { count: 'group.owner', label: 'No longer an owner', icon: 'crown-simple', run: () => owner(m, dots, false) } : null) : { label: 'Make an owner', icon: 'crown-simple', run: () => owner(m, dots, true) }) : null,
      info.may?.manage && !m.me ? { count: 'group.remove', label: 'Take out of the group', icon: 'user-minus', danger: true, run: () => take(m, dots) } : null,
    ];
    const any = items.some((x) => x && x !== 'sep');
    dots.addEventListener('click', () => menu(dots, items));
    return h('div', { class: 'item group-person', 'data-key': m.id, oncontextmenu: any ? (e) => { e.preventDefault(); menu({ x: e.clientX, y: e.clientY }, items); } : null }, pic,
      h('div', { class: 'grow' }, h('b', { dir: 'auto' }, m.name, m.me ? h('span', { class: 'group-you' }, ' (you)') : aiMark(m.id)),
        now?.doing ? h('p', { class: 'group-doing' }, now.doing) : invited && m.by?.name ? h('p', {}, `Invited by ${m.by.name}`) : m.name !== m.id ? h('p', { class: 'mono' }, m.id) : null),
      h('div', { class: 'item-actions' }, m.owner ? h('span', { class: 'badge info' }, 'Owner') : null, invited ? h('span', { class: 'badge warn', title: 'They join when they accept.' }, 'Invited') : null, any ? dots : null));
  }
  const owners = () => info.members.filter((m) => m.owner && !m.deleted).length;
  function drawPeople() {
    if (!info) return;
    const all = sorted();
    const invited = (info.invited || all.filter((m) => m.pending)).filter((m) => !m.deleted);
    const inside = all.filter((m) => !m.pending);
    const q = ui.q.trim().toLowerCase();
    const match = (m) => `${m.name} ${m.id}`.toLowerCase().includes(q);
    const shown = q ? inside.filter(match) : ui.all || inside.length <= FIRST + 1 ? inside : inside.slice(0, FIRST);
    found.replaceChildren(
      q || !info.may?.invite ? null : row('user-plus', 'Add people', { tone: 'blue', run: addPeople }),
      shown.map((m) => personRow(m)),
      (q ? invited.filter(match) : ui.all || inside.length <= FIRST + 1 ? invited : invited.slice(0, 3)).map((m) => personRow(m, true)),
      !q && !ui.all && inside.length > FIRST + 1 ? h('button', { class: 'item group-row more', type: 'button', onclick: () => { ui.all = true; drawPeople(); } }, h('span', { class: 'grow' }, h('b', {}, `Show all ${inside.length + invited.length}`)), icon('caret-down', 'group-go')) : null,
      q && !shown.length && !invited.some(match) ? h('div', { class: 'item note-row' }, 'Nobody by that name here.') : null);
  }
  function peoplePart() {
    const many = info.members.length + (info.invited?.length || 0) > MANY;
    const search = many ? h('label', { class: 'search group-search' }, icon('magnifying-glass'), h('input', { class: 'input', type: 'search', placeholder: 'Search people', 'aria-label': 'Search people', value: ui.q, oninput: (e) => { ui.q = e.target.value; drawPeople(); } })) : null;
    if (!search) ui.q = '';
    people.replaceChildren(label('People'), search, found, info.named ? null : h('p', { class: 'field-hint' }, 'To change who’s here, start a new group.'));
    drawPeople();
  }
  const owner = (m, btn, yes) => change(btn, () => api(`${url}/owners/${enc(m.id)}`, { method: yes ? 'PUT' : 'DELETE', body: {} }), yes ? `${m.name} is an owner now` : `${m.name} is no longer an owner`);
  async function take(m, btn, invited = false) {
    const sure = await confirmBox(invited ? { title: `Take back ${m.name}’s invitation?`, text: `${m.name} may have seen it already, but can’t come in with it any more.`, keep: 'Keep it', action: 'Take it back', danger: true }
      : { title: `Take ${m.name} out?`, text: `${m.name} won’t see this group any more. What ${m.name} wrote stays.`, action: `Take ${m.name} out`, danger: true });
    if (sure) await change(btn, () => api(`${url}/members/${enc(m.id)}`, { method: 'DELETE', body: {} }));
  }
  async function addPeople() {
    const got = await modal({
      title: 'Add people', top: true,
      body: () => {
        const known = new Set([...info.members, ...(info.invited || [])].map((m) => m.id));
        const said = h('div', { class: 'note good', hidden: true, role: 'status' });
        const find = picker({ placeholder: 'Name or id', taken: (a) => known.has(a.id), onPerson: async (a) => {
          const ok = await change(null, () => api(`${url}/members`, { method: 'POST', body: { id: a.id } }));
          if (!ok) return false;
          known.add(a.id);
          said.hidden = false;
          said.textContent = `${a.name} is invited. They join when they accept.`;
          return true;
        } });
        const linked = h('button', { class: 'item group-row', type: 'button' }, h('span', { class: 'group-ic', 'data-tone': 'blue' }, icon('link-simple')), h('span', { class: 'grow' }, h('b', {}, 'Copy group link'), h('p', {}, 'Send it to anyone you want here')));
        linked.addEventListener('click', async () => {
          try {
            if (!link?.link) { link = await api(`${url}/link`, { method: 'POST', body: {} }); drawLink(); }
            if (await copy(link.link)) toast('Link copied', 'good'); else toast(link.link);
          } catch (e) { oops(e); }
        });
        return h('div', { class: 'stack group-add' }, find.node, said, h('div', { class: 'list' }, linked));
      },
    });
    return got;
  }

  // ---------- its link ----------
  const linked = h('section', { class: 'group-part', hidden: true });
  function drawLink() {
    linked.hidden = !link || !info?.may?.invite;
    if (linked.hidden) return;
    const set = (btn, work, ok) => async () => { if (btn && isBusy(btn)) return; try { link = await (btn ? busy(btn, work) : work()); if (on) drawLink(); if (ok) toast(ok, 'good'); } catch (e) { oops(e); if (on) drawLink(); } };
    if (!link.link) {
      const make = h('button', { 'data-count': 'group.link', class: 'btn sm', type: 'button' }, 'Make a link');
      make.addEventListener('click', set(make, () => api(`${url}/link`, { method: 'POST', body: {} })));
      linked.replaceChildren(label('Group link'), h('div', { class: 'list' }, row('link-simple', 'Invite with a link', { detail: 'Whoever opens it can join this group.', end: make })));
      return;
    }
    const cp = h('button', { class: 'btn sm primary', type: 'button' }, icon('copy'), 'Copy');
    cp.addEventListener('click', async () => { if (await copy(link.link)) toast('Link copied', 'good'); });
    const more = h('button', { class: 'btn ghost icon sm', type: 'button', title: 'More', 'aria-label': 'More about the link' }, icon('dots-three'));
    more.addEventListener('click', () => menu(more, [
      { count: 'group.link_new', label: 'Make a new link', icon: 'arrows-clockwise', run: async () => { if (await confirmBox({ title: 'Make a new link?', text: 'The old one stops working. Who is in already stays in.', action: 'Make a new link' })) await set(null, () => api(`${url}/link`, { method: 'POST', body: { renew: true } }), 'New link made')(); } },
      { label: 'Turn off', icon: 'link-break', danger: true, run: set(null, () => api(`${url}/link`, { method: 'DELETE', body: {} }), 'The link is off') },
    ]));
    linked.replaceChildren(label('Group link'), h('div', { class: 'list' },
      h('div', { class: 'item' }, h('input', { class: 'input mono group-link', readonly: true, value: link.link, 'aria-label': 'Group link', onfocus: (e) => e.target.select() }), cp, more),
      row('hand-waving', 'Ask first', { detail: link.ask ? 'You let each person in.' : 'Whoever opens the link joins right away.', end: toggle(link.ask, 'Ask first', (v) => set(null, () => api(`${url}/link`, { method: 'POST', body: { ask: v } }))()) })));
  }

  // ---------- what is in it ----------
  const shared = h('section', { class: 'group-part' });
  function drawShared() {
    shared.replaceChildren(label('Shared'),
      recent.length ? h('div', { class: 'group-strip' }, recent.map((a) => h('button', { type: 'button', title: a.name || 'Picture', 'aria-label': a.name || 'Picture', onclick: () => does.look(cid, 'shared') }, h('img', { src: a.src, alt: '', loading: 'lazy', decoding: 'async', onerror: (e) => e.currentTarget.parentNode?.remove() })))) : null,
      h('div', { class: 'list' },
        row('images', 'Pictures and files', { run: () => does.look(cid, 'shared', 'all') }),
        row('link-simple', 'Links', { run: () => does.look(cid, 'shared', 'links') }),
        row('push-pin', 'Pinned messages', { run: () => does.look(cid, 'pins') })));
  }
  const readShared = () => api(`${url}/chat/shared?kind=all`).then((r) => {
    if (!on) return;
    recent = (r?.items || []).flatMap((e) => e.attachments || []).filter((a) => a.kind === 'image' && a.url).slice(0, 6).map((a) => ({ name: a.name, src: a.link ? `/api/open/thumb?u=${enc(a.link)}` : a.url }));
    if (recent.length) drawShared();
  }, () => {});

  const quiet = h('section', { class: 'group-part' });
  function drawQuiet() {
    quiet.replaceChildren(label('Notifications'), h('div', { class: 'list' }, row('bell-slash', 'Mute', { detail: 'No notifications and no sounds from it. Calls still ring.', end: toggle(does.muted?.(key), 'Mute', async (v, box) => { if ((await does.mute?.(key, v)) === false && on) box.checked = !!does.muted?.(key); }) })));
  }
  const look = h('section', { class: 'group-part', hidden: true });
  function drawLook() {
    look.hidden = !added;
    look.replaceChildren(label('Look'), h('div', { class: 'list' }, row('eraser', 'Clear what was added', { detail: 'Buttons, panels and colours silicons made here, for everyone.', run: async () => {
      if (!await confirmBox({ title: 'Clear what was added?', text: 'This chat goes back to its plain look, for everyone here. Silicons can add things again.', action: 'Clear', danger: true })) return;
      try { await api(`${url}/custom`, { method: 'DELETE', body: {} }); added = false; if (on) drawLook(); toast('Cleared', 'good'); } catch (e) { oops(e); }
    } })));
  }
  const readLook = () => api(`${url}/custom`).then((c) => { if (!on) return; added = hasLook(c); drawLook(); }, () => {});

  // ---------- who may ----------
  const rules = h('section', { class: 'group-part', hidden: true });
  const RULES = [['name', 'Change the name'], ['description', 'Change the description'], ['picture', 'Change the picture'], ['invite', 'Add people']];
  function drawRules() {
    rules.hidden = !info.may?.manage || !info.permissions;
    if (rules.hidden) return;
    rules.replaceChildren(label('Who may'), h('div', { class: 'list' }, RULES.map(([k, words]) => {
      const pick = h('select', { class: 'select group-who', 'aria-label': words }, [['everyone', 'Everyone'], ['owners', 'Owners']].map(([v, t]) => h('option', { value: v, selected: info.permissions[k] === v }, t)));
      pick.addEventListener('change', async () => { pick.disabled = true; if (!await change(null, () => api(url, { method: 'PATCH', body: { permissions: { [k]: pick.value } } })) && on) drawRules(); });
      return h('label', { class: 'item group-rule' }, h('span', { class: 'grow' }, h('b', {}, words)), pick);
    })));
  }

  // ---------- going ----------
  const end = h('section', { class: 'group-part group-end' });
  function drawEnd() {
    end.replaceChildren(h('div', { class: 'list' },
      row('eye-slash', 'Hide from Beetle', { detail: 'It stays on Silicon DM, and comes back when you open it.', run: async () => {
        try { await api(`/api/rail/${enc(key)}/hidden`, { method: 'PUT', body: { hidden: true } }); does.left(cid, { hidden: true, title: info.title }); } catch (e) { oops(e); }
      } }),
      row('flag', 'Report', { run: () => report({ type: 'group', chat: cid }) }),
      info.may?.leave ? row('sign-out', 'Leave group', { danger: true, run: leave }) : null,
      info.may?.end ? row('trash', 'Delete group', { danger: true, run: async () => {
        if (await confirmBox({ title: `Delete ${info.title} for everyone?`, text: 'Nobody can read it any more, you included, and it can’t be brought back.', keep: 'Keep it', action: 'Delete it', danger: true })) await change(null, () => api(url, { method: 'DELETE', body: {} }));
      } }) : null));
  }
  async function leave() {
    if (!info.may.heir) {
      if (await confirmBox({ title: `Leave ${info.title}?`, text: 'You won’t see it any more, and what you wrote stays. Somebody in the group can invite you back.', keep: 'Stay', action: 'Leave', danger: true })) await change(null, () => api(`${url}/leave`, { method: 'POST', body: {} }));
      return;
    }
    // Its only owner: somebody else owns it from then on.
    const others = info.members.filter((m) => !m.me && !m.pending && !m.deleted && !m.legacy);
    let next = others[0]?.id;
    const list = h('div', { class: 'list group-heirs', role: 'radiogroup', 'aria-label': 'Who owns it next' }, others.map((m) => h('label', { class: 'item' }, face(m), h('span', { class: 'grow' }, h('b', {}, m.name), m.name !== m.id ? h('p', { class: 'mono' }, m.id) : null),
      h('input', { type: 'radio', name: 'heir', checked: m.id === next, onchange: () => { next = m.id; } }))));
    await modal({ title: `Leave ${info.title}?`, body: h('div', { class: 'stack' }, h('p', { class: 'lead' }, 'You’re its only owner. Who should look after it next?'), list),
      actions: [{ label: 'Stay' }, { label: 'Hand on and leave', kind: 'danger', run: () => change(null, () => api(`${url}/leave`, { method: 'POST', body: { owner: next } })) }] });
  }

  let first = true;
  function draw() {
    clearTimeout(slow);
    drawHead();
    drawAsks();
    peoplePart();
    drawLink();
    drawRules();
    drawEnd();
    if (!first) return;
    first = false;
    drawShared();
    drawQuiet();
    drawLook();
    body.replaceChildren(asks, people, linked, shared, quiet, look, rules, end);
    lookWho();
    readShared();
    readLook();
  }
  await read();
}
// Whether silicons changed how this chat looks or added anything to it.
const hasLook = (c) => !!c && !!(c.css || c.js || c.head || c.page || c.title || c.blocks?.length || c.hidden?.length || Object.keys(c.theme || {}).length || Object.values(c.standard || {}).some((v) => (Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : !!v)));

// ---------- its picture ----------

// The colours an emoji stands on, the same in every Beetle app.
export const COLOURS = { blue: '#d5e4fd', violet: '#e3daff', green: '#cff3e5', amber: '#fbe8c2', orange: '#fde0c8', coral: '#fcd8d5', rose: '#fcd7e8', grey: '#e8e8e8' };
const EMOJI = ['🏕️', '⛵', '🏠', '🎉', '🍕', '☕', '⚽', '🎸', '🎮', '📚', '💼', '🚀', '💡', '🛠️', '🌱', '🌊', '🔥', '⭐', '❤️', '🐝', '🐞', '🦊', '🐼', '🌈'];
const SIDE = 512;
const canvas = (fill) => {
  const c = h('canvas', { width: String(SIDE), height: String(SIDE) });
  const x = c.getContext('2d');
  x.fillStyle = fill;
  x.fillRect(0, 0, SIDE, SIDE);
  return [c, x];
};
const blobOf = (c, type, q) => new Promise((ok, no) => { c.toBlob((b) => (b ? ok(b) : no(new Error('That picture could not be made.'))), type, q); });
function emojiPicture(emoji, colour) {
  const [c, x] = canvas(COLOURS[colour]);
  x.font = `${Math.round(SIDE * 0.52)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  x.textAlign = 'center';
  x.textBaseline = 'alphabetic';
  const m = x.measureText(emoji);
  x.fillStyle = '#1b1b1b';
  x.fillText(emoji, SIDE / 2, SIDE / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  return blobOf(c, 'image/png');
}
// The middle of a photo as a square, small enough to send. A GIF that is small already goes as it is, so it still moves.
async function photoPicture(file) {
  if (file.type === 'image/gif' && file.size < 2e6) return file;
  const src = URL.createObjectURL(file);
  try {
    const img = h('img', { src });
    await img.decode().catch(() => { throw new Error('That file isn’t a photo Beetle can show.'); });
    const [c, x] = canvas('#fff');
    const s = Math.min(img.naturalWidth, img.naturalHeight) || 1;
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, SIDE, SIDE);
    return await blobOf(c, 'image/jpeg', 0.9);
  } finally { URL.revokeObjectURL(src); }
}

// Resolves with the group as it is then, or undefined.
function pictureDialog({ cid, url, info }) {
  const now = { kind: 'photo', file: null, emoji: '🏕️', colour: toneOf(cid), seeds: Array.from({ length: 8 }, newAvatarSeed), seed: null };
  const preview = h('div', { class: 'group-look' });
  const pane = h('div', { class: 'group-pane' });
  const pills = h('div', { class: 'finds-pills', role: 'tablist', 'aria-label': 'Kind of picture' }, [['photo', 'Photo'], ['emoji', 'Emoji'], ['made', 'Creature']].map(([v, words]) => h('button', { class: 'side-filter-pill', type: 'button', role: 'tab', 'data-kind': v, onclick: () => { now.kind = v; draw(); } }, words)));
  let src = null;
  const show = () => {
    const round = (...kids) => h('span', { class: 'avatar group-pic' }, ...kids);
    if (now.kind === 'photo') preview.replaceChildren(now.file ? round(h('img', { src, alt: '' })) : groupAvatar({ id: cid, title: info.title, pfp: info.pfp }, 'group-pic'));
    else if (now.kind === 'emoji') { const n = round(h('span', { class: 'group-emoji' }, now.emoji)); n.style.background = COLOURS[now.colour]; preview.replaceChildren(n); } else preview.replaceChildren(avatar({ id: 'si:new', seed: now.seed || now.seeds[0] }, 'group-pic'));
  };
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif,image/heic', hidden: true });
  const took = (f) => { if (!f) return; if (src) URL.revokeObjectURL(src); now.file = f; src = URL.createObjectURL(f); draw(); };
  file.addEventListener('change', () => { took(file.files[0]); file.value = ''; });
  function draw() {
    for (const b of pills.children) { b.setAttribute('aria-selected', String(b.dataset.kind === now.kind)); b.setAttribute('aria-pressed', String(b.dataset.kind === now.kind)); }
    show();
    if (now.kind === 'photo') {
      const drop = h('button', { class: 'group-drop', type: 'button', onclick: () => file.click() }, icon('image'), h('span', {}, now.file ? 'Choose another photo' : 'Choose a photo'), h('small', {}, 'or drop one here'));
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); took([...e.dataTransfer.files].find((f) => f.type.startsWith('image/'))); });
      pane.replaceChildren(drop);
    } else if (now.kind === 'emoji') {
      const any = h('input', { class: 'input', type: 'text', placeholder: 'Any emoji', 'aria-label': 'Any emoji', autocomplete: 'off' });
      any.addEventListener('input', () => { const one = firstEmoji(any.value); if (one) { now.emoji = one; show(); for (const b of grid.children) b.setAttribute('aria-pressed', String(b.textContent === one)); } });
      const grid = h('div', { class: 'group-emojis' }, EMOJI.map((e) => h('button', { type: 'button', 'aria-pressed': String(e === now.emoji), onclick: () => { now.emoji = e; draw(); } }, e)));
      pane.replaceChildren(h('div', { class: 'group-colours', role: 'group', 'aria-label': 'Colour' }, Object.entries(COLOURS).map(([k, c]) => h('button', { type: 'button', style: { background: c }, title: k[0].toUpperCase() + k.slice(1), 'aria-label': k, 'aria-pressed': String(k === now.colour), onclick: () => { now.colour = k; draw(); } }))), grid, any);
    } else {
      now.seed ||= now.seeds[0];
      pane.replaceChildren(h('div', { class: 'group-made' }, now.seeds.map((s) => h('button', { type: 'button', 'aria-label': 'A creature', 'aria-pressed': String(s === now.seed), onclick: () => { now.seed = s; draw(); } }, avatar({ id: 'si:new', seed: s }, 'lg')))),
        h('button', { class: 'btn sm', type: 'button', onclick: () => { now.seeds = Array.from({ length: 8 }, newAvatarSeed); now.seed = now.seeds[0]; draw(); } }, icon('shuffle'), 'Show others'));
    }
  }
  draw();
  const send = async () => {
    if (now.kind === 'made') return api(`${url}/picture`, { method: 'POST', body: { seed: now.seed } });
    if (now.kind === 'photo' && !now.file) { toast('Choose a photo first.'); return false; }
    const body = now.kind === 'photo' ? await photoPicture(now.file) : await emojiPicture(now.emoji, now.colour);
    const res = await fetch(`${url}/picture`, { method: 'PUT', credentials: 'same-origin', body, headers: { 'Content-Type': body.type } });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error?.message || 'That picture could not be saved.');
    return data;
  };
  return modal({
    title: 'Group picture', top: true,
    body: h('div', { class: 'stack group-picture' }, preview, pills, pane, file),
    actions: [info.pfp ? { label: 'Remove', kind: 'danger group-off', run: () => api(`${url}/picture`, { method: 'DELETE', body: {} }) } : null, { label: 'Cancel' }, { label: 'Save', kind: 'primary', run: send }],
  }).then((got) => { if (src) URL.revokeObjectURL(src); return got?.id ? got : undefined; });
}
// The last emoji typed, whole (a flag, or a person with a skin colour, is several characters).
function firstEmoji(text) {
  const parts = typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => s.segment) : [...text];
  return parts.reverse().find((s) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(s)) || '';
}

// ---------- the page its link opens ----------

// A link opened before signing in waits in the browser meanwhile, as a silicon's invite does (social.js).
const KEPT = 'beetle:join';
const tokenIn = (hash) => (/^#\/join\/([a-f0-9]{40})$/.exec(hash || '') || [])[1] || null;
export function keepJoin(token = tokenIn(window.location.hash)) { try { if (token) window.localStorage.setItem(KEPT, token); } catch { /* private mode */ } }
export function takeJoin() { try { const t = window.localStorage.getItem(KEPT); window.localStorage.removeItem(KEPT); return t || null; } catch { return null; } }
export async function joinTeaser(token = tokenIn(window.location.hash)) {
  if (!token) return null;
  const i = await api(`/api/join/${enc(token)}`).catch(() => null);
  return i && h('div', { class: 'invite-teaser' }, groupAvatar({ id: i.group.seed, title: i.group.title, pfp: i.group.pfp }), h('div', {}, h('b', {}, `${i.by.name} invited you to ${i.group.title}`), h('p', {}, i.ask ? 'Sign in to ask to join.' : 'Sign in to join.')));
}

export async function joinPage(ctx, main, token) {
  document.title = 'Join a group · Beetle';
  let on = true;
  ctx.onLeave?.(() => { on = false; });
  const at = `/api/join/${enc(token)}`;
  const link = { type: 'invite', link: `${window.location.origin}/#/join/${token}` };
  const sheet = (...kids) => { if (on) main.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'page-in narrow' }, h('div', { class: 'invite-card' }, ...kids)))); };
  const away = (words = 'Not now') => h('button', { class: 'btn lg ghost', type: 'button', onclick: () => ctx.go('#/') }, words);
  const line = (...kids) => h('div', { class: 'row', style: { justifyContent: 'center' } }, ...kids);
  sheet(spinner());
  async function draw() {
    let i;
    try { i = await api(at); } catch (e) {
      return sheet(h('span', { class: 'invite-ic' }, icon('link-break')), h('h1', {}, 'This link doesn’t work'), h('p', {}, saying(e)), line(away('Back')));
    }
    const g = i.group;
    if (on) document.title = `${g.title} · Beetle`;
    const act = (words, run) => {
      const b = h('button', { class: 'btn primary lg', type: 'button' }, words);
      b.addEventListener('click', () => { if (!isBusy(b)) busy(b, run).catch((e) => { problem.textContent = saying(e); problem.hidden = false; }); });
      return b;
    };
    const problem = h('div', { class: 'note bad', hidden: true });
    const pic = groupAvatar({ id: g.seed, title: g.title, pfp: g.pfp }, 'xl');
    const about = [h('h1', {}, g.title), g.count ? h('p', { class: 'muted' }, countWords(g)) : null, g.description ? h('p', { class: 'invite-about' }, g.description) : null];
    if (!i.me) return sheet(pic, about, h('p', { class: 'invite-about' }, `${i.by.name} invited you.`), act(i.ask ? 'Sign in to ask to join' : 'Sign in to join', async () => { keepJoin(token); ctx.signIn(); }), reportLink(link, { signedIn: false }));
    if (i.me.state === 'in') return sheet(pic, about, h('p', { class: 'invite-about' }, 'You are in this group.'), act('Open', async () => ctx.go(`#/c/${enc(i.chat.id)}`)));
    if (i.me.state === 'asked') return sheet(pic, about, h('p', { class: 'invite-about' }, 'You asked to join. It shows up in your chats when someone there lets you in.'), problem, line(act('Done', async () => ctx.go('#/')), h('button', { class: 'btn lg ghost', type: 'button', onclick: async () => { try { await api(at, { method: 'DELETE', body: {} }); await draw(); } catch (e) { oops(e); } } }, 'Take it back')));
    return sheet(pic, about, h('p', { class: 'invite-about' }, i.ask ? 'Someone there lets you in.' : `${i.by.name} invited you.`), problem, line(away(), act(i.ask ? 'Ask to join' : 'Join', async () => {
      const r = await api(at, { method: 'POST', body: {} });
      if (!r.chat) { await draw(); return; }
      await Promise.resolve(ctx.refresh?.()).catch(() => {});
      if (on) ctx.go(`#/c/${enc(r.chat.id)}`);
    })), reportLink(link));
  }
  return draw();
}
