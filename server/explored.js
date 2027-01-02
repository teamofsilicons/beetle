// How deep a carbon already is in Beetle, for their own silicon: which of the things in features.js they use.
// It is there so that a silicon looks before it suggests. Only what Beetle knows anyway, and only for the
// silicon's custodian: what someone else uses is not its business. A thing with no word here can't be told.
import * as custom from './custom.js';
import * as home from './home.js';
import * as phone from './phone.js';
import * as rail from './rail.js';
import { homeKey } from './records.js';
import * as silicons from './silicons.js';

const KINDS = { android: 'Android', ios: 'an iPhone or iPad', macos: 'a Mac', windows: 'a Windows PC' };
const list = (names, most = 4) => (names.length > most ? `${names.slice(0, most).join(', ')} and ${names.length - most} more` : names.join(', '));
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// `me`: whom it is about. An organization's silicon says whose it means.
export async function of(spec, origin, me = spec.owner) {
  const used = {};
  // `what`: words for it, or false when they don't use it.
  const say = (id, what) => { used[id] = what || false; };
  // One part that can't be read says nothing, and leaves the rest.
  const part = async (read) => { try { await read(); } catch { /* not known now */ } };

  await part(async () => {
    const mine = silicons.all().filter((s) => s.owner === spec.owner);
    say('create', mine.length > 0 && count(mine.length, 'silicon'));
    say('team', mine.length > 1 && list(mine.map((s) => s.displayName || s.handle)));
    const guests = new Set(mine.flatMap((s) => s.guests || []));
    say('share', guests.size > 0 && count(guests.size, 'guest'));
    const own = custom.contentOf(custom.read({ handle: spec.handle, carbon: me }));
    const parts = own.standard.actions.length + own.standard.panels.length;
    say('panels', parts > 0 && `${count(parts, 'button or panel', 'buttons and panels')} from you`);
    say('html', !!(own.page || own.blocks.length || own.css || own.js) && 'something of yours');
  });
  await part(async () => {
    const chats = rail.recordsOf(me);
    say('groups', chats.some((c) => c.kind === 'group') && count(chats.filter((c) => c.kind === 'group').length, 'group'));
  });
  await part(async () => {
    const { connected } = await home.view(homeKey(spec));
    const names = (from) => [...new Set(connected.filter((a) => ['claude', 'codex', 'agy'].includes(a.provider) === from).map((a) => a.providerName))];
    say('accounts', list(names(true)));
    say('more-accounts', list(names(false)));
  });
  await part(async () => {
    const has = phone.usedBy(spec, me);
    const kinds = (computers) => list([...new Set(has.devices.filter((d) => phone.isComputer(d) === computers).map((d) => KINDS[d.platform] || 'a phone'))]);
    say('phone-app', kinds(false));
    say('computer-app', kinds(true));
    const parts = (ids) => list(ids.filter((c) => has.allowed.includes(c)).map(phone.labelOf));
    if (kinds(false)) {
      say('ask', parts(['notify']) && 'Notifications allowed for you');
      say('places', has.rules.near > 0 && count(has.rules.near, 'rule'));
      say('triggers', has.rules.all > has.rules.near && count(has.rules.all - has.rules.near, 'rule'));
      say('widgets', has.widgets > 0 && `${count(has.widgets, 'widget')} of yours placed`);
      say('life', parts(['calendar', 'reminders', 'contacts']));
      say('health', parts(['health']));
      say('phone-controls', parts(['media', 'clipboard', 'device']));
    } else for (const id of ['ask', 'alarms', 'places', 'triggers', 'widgets', 'live', 'life', 'health', 'phone-controls']) say(id, false);
    say('terminal', parts(['terminal']) && 'allowed for you');
    say('files', parts(['files']) && 'allowed for you');
    say('apps', parts(['control', 'screen']));
    say('scripts', parts(['automation']) && 'allowed for you');
  });
  return used;
}
