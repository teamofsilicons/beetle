// Silicon UI's parts a silicon may write in its HTML (web/tab/sx.js draws them), each with what it
// takes and an example to copy: `beetle-interface components`. test/interface-parts.test.js checks
// that this list and the elements are the same ones.
import { HttpError } from './util.js';

const VALUE = 'store="key" keeps the value in this interface’s storage by itself; or listen for change (event.detail).';
export const PARTS = [
  { name: 'button', about: 'A button.', takes: 'kind: primary secondary soft ghost danger · size: sm lg · icon · loading · disabled · sends="words" sends them as the person · opens="a dialog’s id"',
    example: '<sx-button icon="car" sends="I am leaving now">Leaving now</sx-button>\n<sx-button kind="secondary" icon="map-pin">Show the map</sx-button>' },
  { name: 'card', about: 'A box for one thing.', takes: 'heading · text · slot="media" above, slot="end" beside the heading',
    example: '<sx-card heading="6E 512 to Goa" text="Friday, 07:40">\n  <sx-badge slot="end" tone="success">On time</sx-badge>\n  <sx-progress label="Packed" value="40" show-value></sx-progress>\n</sx-card>' },
  { name: 'list', about: 'Rows in a box: sx-list with sx-row in it.', takes: 'sx-list: plain (no box) · sx-row: heading · text · icon · press (it can be clicked) · done · slot="start", slot="end"',
    example: '<sx-list>\n  <sx-row icon="train-simple" heading="Train to the coast" text="9:10, platform 4"></sx-row>\n  <sx-row icon="boat" heading="Ferry" text="11:30" press onclick="beetle.send(\'Tell me about the ferry\')">\n    <sx-badge slot="end">Booked</sx-badge>\n  </sx-row>\n</sx-list>' },
  { name: 'input', about: 'One line to type in.', takes: `label · placeholder · type: text number date time email url · hint · error · value · name. ${VALUE}`,
    example: '<sx-input label="Budget" type="number" placeholder="200" hint="For the whole weekend" store="budget"></sx-input>' },
  { name: 'textarea', about: 'A few lines to type in.', takes: `label · placeholder · rows · hint · error · value · name. ${VALUE}`,
    example: '<sx-textarea label="Notes" placeholder="Anything to remember" rows="3" store="notes"></sx-textarea>' },
  { name: 'select', about: 'One choice from a menu.', takes: `label · hint · value · options as <option value="…">. ${VALUE}`,
    example: '<sx-select label="Weekly goal" store="goal">\n  <option value="10">10 km</option>\n  <option value="25">25 km</option>\n</sx-select>' },
  { name: 'segmented', about: 'One choice, all of them in sight. For two to four short ones.', takes: `value · wide · options as <option value="…" icon="…">. ${VALUE}`,
    example: '<sx-segmented store="view" aria-label="Show">\n  <option value="day">Day</option>\n  <option value="week">Week</option>\n</sx-segmented>' },
  { name: 'switch', about: 'On or off, at once.', takes: `checked · text (a line under it). ${VALUE}`,
    example: '<sx-switch store="remind" text="The evening before">Remind me</sx-switch>' },
  { name: 'checkbox', about: 'A tick.', takes: `checked · text (a line under it) · strike (crossed out when ticked). ${VALUE}`,
    example: '<sx-checkbox strike store="tent">Pack the tent</sx-checkbox>' },
  { name: 'slider', about: 'A number from a range.', takes: `label · min · max · step · unit · value. ${VALUE}`,
    example: '<sx-slider label="Pace" min="1" max="10" unit="/ 10" value="6" store="pace"></sx-slider>' },
  { name: 'tabs', about: 'A few views, one shown at a time: sx-tabs with sx-tab in it.', takes: 'sx-tabs: value (the label shown) · sx-tab: label',
    example: '<sx-tabs>\n  <sx-tab label="Today">Two things to do</sx-tab>\n  <sx-tab label="Later">Nothing yet</sx-tab>\n</sx-tabs>' },
  { name: 'dialog', about: 'Opens over the chat; from the bottom edge on a narrow screen.', takes: 'id · heading · text · open · slot="footer". In a script: el.show(), el.close()',
    example: '<sx-button kind="secondary" opens="costs">Costs</sx-button>\n<sx-dialog id="costs" heading="Costs" text="So far">\n  <sx-metric label="Spent" value="€184" change="+12%"></sx-metric>\n  <sx-button slot="footer" sends="Add a cost">Add one</sx-button>\n</sx-dialog>' },
  { name: 'badge', about: 'One or two words about a state.', takes: 'tone: success info warning danger · icon · size: sm',
    example: '<sx-badge tone="success" icon="check">Booked</sx-badge>' },
  { name: 'alert', about: 'Something they should see.', takes: 'tone: info success warning danger · heading · dismiss',
    example: '<sx-alert tone="warning" heading="Gate changed" dismiss>Go to B14 instead.</sx-alert>' },
  { name: 'progress', about: 'How far along.', takes: 'value · max (100) · label · show-value · store="key" follows a number in the storage',
    example: '<sx-progress label="Packed" value="40" show-value store="packed"></sx-progress>' },
  { name: 'metric', about: 'One number that matters.', takes: 'label · value · change (+ is green, - is red) · text',
    example: '<sx-metric label="This week" value="18 km" change="+4 km" text="Two runs to go"></sx-metric>' },
  { name: 'avatar', about: 'A face.', takes: 'name · src (https) · size: sm lg xl · status: online offline',
    example: '<sx-avatar name="Ana Ruiz" status="online"></sx-avatar>' },
  { name: 'empty', about: 'For when there is nothing to show yet.', takes: 'icon · heading · text · a button in it',
    example: '<sx-empty icon="airplane-tilt" heading="No trips yet" text="Tell me where you want to go.">\n  <sx-button sends="Plan a trip with me">Plan one</sx-button>\n</sx-empty>' },
  { name: 'icon', about: 'A Phosphor icon, in the colour of the words around it.', takes: 'name (phosphoricons.com) · size (18) · fill',
    example: '<sx-icon name="airplane-tilt" size="24"></sx-icon>' },
];
const COLOURS = 'They take the chat’s own colours, corners and type. Inside your own HTML use the same: var(--accent), var(--text), var(--muted), var(--line), var(--panel), var(--radius-container).';

export const list = () => ({ parts: PARTS.map(({ name, about }) => ({ name, about })), colours: COLOURS });
export function one(name) {
  const want = String(name).toLowerCase().replace(/^sx-/, '').replace(/^(row)$/, 'list').replace(/^(tab)$/, 'tabs');
  if (want === 'all') return { parts: PARTS, colours: COLOURS };
  const found = PARTS.find((p) => p.name === want);
  if (!found) throw new HttpError(404, 'not_found', `There is no part “${name}”.`, `There is: ${PARTS.map((p) => p.name).join(', ')}.`);
  return { ...found, element: `sx-${found.name}` };
}
