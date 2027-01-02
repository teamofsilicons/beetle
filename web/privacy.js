// Settings → Privacy: what Beetle's team sees of how somebody uses Beetle (the switch, a copy, deleting it), and in an
// organization what its admins see. And the one switch of an organization's owner, for everyone in it. The words for counting
// come from the server (docs/analytics.md, "What each app needs"); where nothing is counted, those rows are left out.
import { api, h, modal, oops, toast } from './ui.js';
import * as measure from './measure.js';
import { card, row, toggle } from './hub-parts.js';
import { ownActivity } from './org-activity.js';

const counts = () => { const m = measure.now(); return m?.text?.settings && !['not_here', 'age'].includes(m.settled) ? m : null; };
export const hasPrivacy = (ctx) => !!ctx.me.org || !measure.now() || !!counts();       // not known yet: the page waits for the answer
const more = (m) => h('a', { href: m.link, target: '_blank', rel: 'noopener' }, m.text);
const about = (text, link) => h('span', {}, text, ' ', more(link));

export function privacyPage(ctx, box, t) {
  const mine = h('div', {});
  const admins = ctx.me.org ? h('div', {}) : null;
  box.append(mine, ...(admins ? [admins] : []));
  const draw = () => {
    const m = counts();
    if (!t.still()) return;
    if (!m) { mine.replaceChildren(); return; }
    const w = m.text.settings;
    const byOrg = m.settled === 'organization';
    const at = document.activeElement?.closest?.('[data-key]')?.dataset.key;
    mine.replaceChildren(card(
      row({ id: 'share-use', title: w.title, about: h('span', {}, about(w.about, w.more), byOrg ? h('span', { class: 'hub-why' }, w.organization) : null), end: toggle(m.on && !byOrg, async (on) => {
        try { await measure.turn(on); } catch (e) { oops(e); return false; }
        toast(on ? w.on : w.off);
        draw();
        return true;
      }, { label: w.title, disabled: byOrg, key: 'share-use' }) }),
      row({ id: 'use-copy', title: w.copy.title, about: w.copy.about, run: copy }),
      row({ id: 'use-remove', title: w.remove.title, about: w.remove.about, run: () => remove(w.remove, draw) })));
    if (at) mine.querySelector(`[data-key="${CSS.escape(at)}"]`)?.focus({ preventScroll: true });
  };
  draw();
  measure.read().then(draw, () => {});
  if (admins) ownActivity(ctx, admins, t);
}
async function copy(e) {
  const b = e.currentTarget;
  b.disabled = true;
  try {
    const file = await api(measure.COPY);
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' })), download: 'what-beetle-counted.json' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } catch (err) { oops(err); } finally { b.disabled = false; }
}
async function remove(w, done) {
  const yes = await modal({ title: w.ask, actions: [{ label: w.no }, { label: w.yes, kind: 'danger', run: () => measure.remove().then(() => true) }] });
  if (!yes) return;
  toast(w.done);
  done();
}

// Among an organization's settings, for its owners alone. Answers a place that fills itself, or stays empty.
export function teamSwitch(ctx) {
  const place = h('div', { class: 'team-use' });
  if (ctx.me.org?.role === 'owner') {
    const draw = (m) => place.replaceChildren(...(m.here ? [card(row({ id: 'people-use', title: m.text.title, about: about(m.text.about, m.text.more), end: toggle(m.on, async (on) => {
      try { draw(await api('/api/measure/organization', { method: 'PUT', body: { on } })); } catch (e) { oops(e); return false; }
      toast(on ? m.text.on : m.text.off);
      return true;
    }, { label: m.text.title, key: 'people-use' }) }))] : []));
    api('/api/measure/organization').then(draw, () => {});
  }
  return place;
}
