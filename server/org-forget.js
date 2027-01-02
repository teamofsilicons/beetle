// What organizations keep of somebody, when that person's account goes from Beetle (trust-leave.js, `also`).
//
// An organization's log and its activity are its own record, so somebody who leaves stays in them for as long as those are kept. Of
// somebody under 18 nothing may stay, so there it is as if they had never been named: lines of the log go on without them.
import * as auth from './auth.js';
import * as orgs from './orgs.js';
import * as activity from './org-activity.js';
import * as links from './org-links.js';
import * as settings from './org-settings.js';
import * as requests from './silicon-requests.js';
import * as silicons from './silicons.js';
import * as social from './social.js';

// Whoever goes: nobody waits for them any more, and no device has to hear why a sign-in of theirs ended. Answers the names they had there.
export function forgetWaiting(who) {
  return [...links.forgetAsked(who), ...social.forgetAsked(who), ...auth.forgetEndedOf(who)];
}

// Somebody under 18: nowhere in any organization. Before whatever else of them goes, while it is known what they were called.
export function forgetPerson(who) {
  const { uuid } = who;
  const names = [who.id, ...auth.signIns().filter((s) => s.account.uuid === uuid).map((s) => s.account.display_name), ...forgetWaiting(who), ...orgs.forgetPerson(who), ...links.forgetPerson(who), ...social.forgetPerson(who), ...requests.forgetPerson(who)];
  settings.forgetPerson(uuid);
  for (const spec of silicons.all()) {
    const made = spec.maker?.uuid === uuid;
    if (!made && !spec.use?.people?.includes(uuid)) continue;
    if (made) { names.push(spec.maker.name, spec.maker.id); spec.maker = null; }
    if (spec.use?.people) spec.use.people = spec.use.people.filter((u) => u !== uuid);
    silicons.save(spec);
  }
  activity.forgetPerson(who, names);
}
