// The accounts signed in on this device, as the menu at the foot of the chat list shows them (foot.js): the one
// in use has the tick. Today there is one, the person's own. Switching between several is done here and nowhere
// else: put them in this list, each with what choosing it does.
//
//   { id, name, face: { id, uuid, displayName, pfp }, current, pick() }
export function accountsHere({ me, go }) {
  const name = me.display_name || me.id;
  return [
    // Choosing the one in use opens what Beetle knows of it.
    { id: me.id, name, face: { id: me.id, uuid: me.uuid, displayName: name, pfp: me.pfp_url }, current: true, pick: () => go('#/settings/account') },
  ];
}
