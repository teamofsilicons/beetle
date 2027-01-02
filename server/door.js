// Who an organization's silicon listens to. What is written to it in Beetle is decided where it comes in (may.js), but on Silicon DM
// and Ring anyone can write to it and call it. So its runner stands at the door (runner/door.py) and is told here whom to let in, as
// the silicon starts and each time that changes. An individual's silicon has no door: it listens to whoever writes to it, as ever.
import { isOrg, nameOfHome, orgIn, useOf, why } from './may.js';
import * as orgs from './orgs.js';
import * as people from './people.js';
import * as records from './records.js';
import * as silicons from './silicons.js';
import * as sup from './supervisor.js';

export function doorOf(spec) {
  if (!isOrg(spec.owner)) return null;
  const org = orgIn(spec.owner);
  const everyone = useOf(spec) === 'everyone';
  const members = everyone ? [] : [...Object.values(orgs.look(org)?.people || {}), ...orgs.standings(org)].filter((p) => p.id && why({ id: p.id }, spec));
  return {
    org, open: spec.open === true, guests: [...(spec.guests || [])].sort(),
    // Somebody chosen whom Beetle doesn't know by name yet has a uuid all the same.
    people: everyone ? 'everyone' : [...new Set([...members.flatMap((p) => [p.id, p.uuid]), ...(spec.use?.people || [])])].filter(Boolean).sort(),
    says: `Hi, I’m ${spec.displayName || spec.id}. I can only talk with people ${nameOfHome(spec.owner)} has let in. Whoever gave you my name can help with that.`,
  };
}
sup.doorBy(doorOf);

// Whatever happened, what each runner goes by is compared with what it was told.
const due = new Set();
function soon(org) {
  if (!org || due.has(org)) return;
  due.add(org);
  setTimeout(() => {
    due.delete(org);
    for (const spec of silicons.all()) if (orgIn(spec.owner) === org) { try { sup.tellDoor(spec); } catch (e) { console.error(`[beetle] the door of ${spec.id}:`, e); } }
  }, 20).unref();
}
orgs.watch(({ org }) => soon(org));
records.onSpec((spec) => soon(orgIn(spec.owner)));                   // its name, who can use it, its guests
people.watch(({ id }) => soon(orgs.orgOf(id)));
