import { askServer } from './backend.js';
import { api, h, icon, modal, spinner } from './ui.js';

// Only the open dialog holds the transcript. Starting a chat is lazy, so looking at the
// catalog or checking a connection never sends a prompt.
export async function testChat(provider, account, standIn) {
  const body = h('div', { class: 'test-chat' }, spinner('Looking up models…'));
  let closed = false;
  let key = '';
  let sent = false;
  let close;
  const end = () => {
    if (!key) return;
    askServer('/api/home/chats/' + encodeURIComponent(key), { method: 'DELETE', keepalive: true }).catch(() => {});
    key = '';
  };
  const dialog = modal({ title: 'Test chat', body: (done) => { close = done; return body; } });
  const leave = () => { end(); close(); };
  window.addEventListener('pagehide', leave);
  window.addEventListener('hashchange', leave);

  async function load() {
    body.replaceChildren(spinner('Looking up models…'));
    let models;
    try {
      models = (await api('/api/home/targets')).filter((m) => m.account === account.id);
      if (!models.length) throw new Error('This account has no available models yet. Check its sign-in and refresh Home.');
    } catch (e) {
      body.replaceChildren(h('p', { class: 'note bad' }, e.message), h('button', { class: 'btn', type: 'button', onclick: load }, 'Try again'));
      return;
    }
    if (closed) return;
    const picker = h('select', { class: 'select', 'aria-label': 'Test model' },
      models.map((m) => h('option', { value: m.address }, m.label)));
    const log = h('div', { class: 'test-thread', role: 'log', 'aria-label': 'Temporary messages' });
    const empty = h('div', { class: 'test-intro' }, icon('chats-circle'), h('b', {}, 'Temporary chat'),
      h('p', {}, standIn ? 'This account gives simulated replies.' : 'Messages go directly to this account and count toward its usage.'),
      h('p', {}, 'Beetle closes the session when you leave or after 10 minutes of inactivity. Provider logs may remain.'));
    log.append(empty);
    const input = h('textarea', { class: 'input', rows: '2', maxlength: '8000', placeholder: 'Send a test message…', 'aria-label': 'Test message' });
    const send = h('button', { class: 'btn primary icon', type: 'button', 'aria-label': 'Send test message', disabled: true }, icon('arrow-up'));
    const reset = h('button', { class: 'btn sm', type: 'button', title: 'End this chat and choose a model', onclick: () => {
      end();
      picker.disabled = false;
      reset.hidden = true;
      log.replaceChildren(empty);
      input.focus();
    } }, icon('plus'), 'New chat');
    reset.hidden = true;
    const bottom = () => { log.scrollTop = log.scrollHeight; };
    const submit = async () => {
      if (send.disabled || !input.value.trim()) return;
      const text = input.value.trim();
      input.value = '';
      picker.disabled = send.disabled = reset.disabled = true;
      send.replaceChildren(h('span', { class: 'spin' }));
      const label = picker.selectedOptions[0].textContent;
      const reply = spinner(key ? 'Waiting for ' + label + '…' : 'Opening a temporary session…');
      empty.remove();
      log.append(h('div', { class: 'test-bubble mine' }, text), reply);
      bottom();
      try {
        if (!key) {
          ({ key } = await api('/api/home/chats', { method: 'POST', body: { account: account.id, address: picker.value } }));
          if (closed) { end(); return; }
          reply.replaceChildren(h('span', { class: 'spin' }), 'Waiting for ' + label + '…');
        }
        sent = true;
        const result = await api('/api/home/chats/' + encodeURIComponent(key), { method: 'POST', body: { text } });
        if (closed) return;
        reply.replaceWith(h('div', { class: 'test-bubble' }, result.text), h('small', {}, label, ' · ', result.ms + ' ms'));
      } catch (e) {
        if (closed) return;
        end();
        reply.replaceWith(h('div', { class: 'note bad', role: 'alert' }, e.message + ' The next message starts a new chat.'));
        if (!input.value) input.value = text;
        picker.disabled = false;
      } finally {
        reset.disabled = false;
        reset.hidden = false;
        send.replaceChildren(icon('arrow-up'));
        send.disabled = !input.value.trim();
        bottom();
      }
    };
    send.addEventListener('click', submit);
    input.addEventListener('input', () => { send.disabled = reset.disabled || !input.value.trim(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
    });
    body.replaceChildren(h('div', { class: 'test-target' }, h('b', {}, account.name), h('span', {}, provider.product)),
      h('div', { class: 'row' }, picker, reset), log,
      h('div', { class: 'test-write' }, input, send));
    if (matchMedia('(pointer: fine)').matches) input.focus();
  }
  load();
  await dialog;
  closed = true;
  window.removeEventListener('pagehide', leave);
  window.removeEventListener('hashchange', leave);
  end();
  return sent;
}
