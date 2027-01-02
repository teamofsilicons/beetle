// Somebody in an organization was given another handle, so they have another id from now on (people.js). Their files stay theirs: those
// are found by who they are. What else says the old id is put right here, before anything goes on under the new one: files with the
// id inside, what is kept in memory by it, and the lists of guests they are in.
import * as actions from './actions.js';
import * as attention from './attention.js';
import * as calllog from './calllog.js';
import * as computer from './computer.js';
import * as mutes from './mutes.js';
import * as people from './people.js';
import * as phone from './phone.js';
import * as rail from './rail.js';
import * as requests from './silicon-requests.js';
import * as social from './social.js';
import * as blocks from './trust-blocks.js';

const each = (name, fn) => { try { fn(); } catch (e) { console.error(`[beetle] another id, ${name}:`, e); } };
people.watch(({ was, id }) => {
  attention.save(was);
  for (const who of [was, id]) for (const m of [rail, calllog, mutes, attention]) each('kept in memory', () => m.forgetAccount(who));
  each('phones', () => phone.renamed(was, id));
  each('computers', () => computer.renamed(was, id));
  each('what a phone is asked to do', () => actions.renamed(was, id));
  each('requests', () => requests.renamed(was, id));
  each('blocks', () => blocks.renamed(was, id));
  each('guests', () => social.renamed(was, id));
}, { first: true });
people.watch(({ id }) => each('phones', () => phone.keepFor(id)));
