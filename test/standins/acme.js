// What the stand-ins hold for organizations: made-up people in a made-up organization, Acme, as an owner, an admin, somebody who
// looks after a team, members and a guest see it; two more organizations; and a month of what they did. Nobody here is real.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { uuidOf } from './dm.js';
import { png } from './services.js';

const DAY = 86400000;
const ago = (days, hours = 0) => new Date(Date.now() - days * DAY - hours * 3600000).toISOString();
const secs = (iso) => Math.floor(Date.parse(iso) / 1000);
// The same numbers every time.
const dice = (what) => crypto.createHash('sha256').update(String(what)).digest().readUInt32BE(0) / 2 ** 32;
export const sidOf = (id, n = 0) => crypto.createHash('sha256').update(`standin ${id} ${n}`).digest('hex').slice(0, 48);

// Who is signed in to Beetle as it starts, and on what: [account, device, app, days since it signed in, hours since it was used].
const MAC = ['mac', 'BeetleMac/1.4.0 (macOS 26.2)'];
const PHONE = ['iphone', 'BeetleiOS/1.4.0 (iPhone; iOS 26.2)'];
const ANDROID = ['android', 'BeetleAndroid/1.4.0 (Android 16)'];
const WIN = ['windows', 'BeetleWindows/1.3.0 (Windows 11)'];
const WEB = ['web', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'];
const SIGNED_IN = [
  ['c:dev', WEB, 40, 0.1], ['c:dev.acme', WEB, 30, 0.1], ['c:dev.globex', WEB, 12, 20],
  ['c:ana', PHONE, 60, 3], ['c:ana.acme', MAC, 28, 0.5], ['c:ana.acme', PHONE, 28, 2], ['c:bochen.acme', WIN, 25, 5], ['c:theo.acme', ANDROID, 20, 30], ['c:ines.acme', MAC, 22, 1], ['c:mila.acme', WEB, 9, 8],
  ['c:sam', WEB, 15, 4], ['c:rosa', WEB, 3, 1], ['c:lee', MAC, 50, 6], ['c:noor', WEB, 0, 0],
];

export function people({ accounts, orgs, dms }) {
  const add = (id, display_name, about, more = {}) => accounts.add({ id, display_name, about, ...more });
  const dev = add('c:dev', 'Dev Marlow', 'Individual, and the owner of Acme');
  const ana = add('c:ana', 'Ana Ruiz', 'Individual, and an admin of Acme');
  const bo = add('c:bo', 'Bo Chen', 'Individual, and in Acme’s Design team');
  const theo = add('c:theo', 'Theo Park', 'Individual, and a member of Acme');
  const ines = add('c:ines', 'Inès Moreau', 'Individual, and looks after Acme’s Support team');
  const omar = add('c:omar', 'Omar Haddad', 'Individual, and the other owner of Acme. Not signed in to Beetle');
  const mila = add('c:mila', 'Mila Novak', 'Individual, and may make silicons in Acme');
  const lee = add('c:lee', 'Lee Tan', 'Individual, and the owner of Globex');
  add('c:sam', 'Sam Okoye', 'Individual, and a guest of one of Acme’s silicons');
  add('c:rosa', 'Rosa Lima', 'Individual, and asks to come in to Acme');
  add('c:noor', 'Noor Aziz', 'Individual, and new to Beetle', { email: 'noor@example.com' });
  add('c:kim', 'Kim Berg', 'Individual, with an invitation by email', { email: 'kim@example.com' });

  const logo = (id, rgb) => { orgs.logos.set(id, { type: 'image/png', body: png(256, 256, rgb), logo_url: `${orgs.base}/logo/${id}` }); return `${orgs.base}/logo/${id}`; };
  const acme = orgs.make('acme', 'Acme', dev, 'dev', { logo_url: logo('l_acacacac', [226, 88, 52]), at: secs(ago(30, 6)) });
  const at = (days) => ({ at: secs(ago(days)) });
  const design = orgs.team(acme, 'Design', [], { description: 'How it looks and reads.', ...at(29) });
  const support = orgs.team(acme, 'Support', [], { description: 'Answers customers.', ...at(29) });
  const operations = orgs.team(acme, 'Operations', [], at(27));
  orgs.join(acme, ana, 'ana', { admin: true, manage_admins: true, ...at(28) });
  orgs.join(acme, omar, 'omar', { owner: true, admin: true, manage_admins: true, ...at(28) });
  orgs.join(acme, bo, 'bochen', { teams: [design.id], ...at(25) });
  orgs.join(acme, ines, 'ines', { teams: [support.id], team_admins: [support.id], ...at(22) });
  orgs.join(acme, theo, 'theo', { teams: [support.id], ...at(20) });
  orgs.join(acme, mila, 'mila', { teams: [operations.id], ...at(9) });
  const by = (handle) => accounts.get(`c:${handle}.acme`).uuid;
  for (const [handle, name, maker, days] of [['pebble', 'Pebble', 'dev', 26], ['atlas', 'Atlas', 'ana', 21], ['ledger', 'Ledger', 'omar', 18], ['quill', 'Quill', 'mila', 8], ['echo', 'Echo', 'ana', 27]]) orgs.silicon(acme, handle, name, { by: by(maker), ...at(days) });
  orgs.note(acme, 'team.admin_set', by('dev'), { team: support.id, member: by('ines'), admin: true, ...at(21) });
  orgs.note(acme, 'admin.changed', by('dev'), { member: by('ana'), admin: true, ...at(27) });
  acme.invites.push(
    { id: 'aaaaaaaaaaaaaaaaaaaaaa01', target: 'kim@example.com', target_uuid: null, handle: 'kim', teams: [support.id], team_admins: [], admin: false, manage_admins: false, settings: {}, invited_by: by('ana'), created_at: secs(ago(2)), expires_at: secs(ago(-12)), status: 'pending', accepted_by: null },
    { id: 'aaaaaaaaaaaaaaaaaaaaaa02', target: 'c:lee', target_uuid: lee.uuid, handle: 'lee', teams: [design.id], team_admins: [], admin: true, manage_admins: false, settings: {}, invited_by: by('dev'), created_at: secs(ago(1)), expires_at: secs(ago(-13)), status: 'pending', accepted_by: null },
    { id: 'aaaaaaaaaaaaaaaaaaaaaa03', target: 'pat@example.com', target_uuid: null, handle: 'pat', teams: [], team_admins: [], admin: false, manage_admins: false, settings: {}, invited_by: by('ana'), created_at: secs(ago(17)), expires_at: secs(ago(3)), status: 'pending', accepted_by: null },
  );
  const globex = orgs.make('globex', 'Globex', lee, 'lee', { logo_url: logo('l_910be800', [42, 110, 187]), at: secs(ago(45)) });
  const research = orgs.team(globex, 'Research', [], at(44));
  orgs.join(globex, dev, 'dev', { teams: [research.id], ...at(12) });
  orgs.silicon(globex, 'juniper', 'Juniper', at(40));
  orgs.silicon(globex, 'vault', 'Vault', at(40));
  // One Dev is in and isn't signed in to here, and one that asks for them.
  const northwind = orgs.make('northwind', 'Northwind', theo, 'theo', { at: secs(ago(60)) });
  orgs.join(northwind, dev, 'dev', { admin: true, ...at(50) });
  const initech = orgs.make('initech', 'Initech', mila, 'mila', { logo_url: logo('l_11117ec4', [92, 70, 156]), at: secs(ago(70)) });
  initech.invites.push({ id: 'bbbbbbbbbbbbbbbbbbbbbb01', target: 'c:dev', target_uuid: dev.uuid, handle: 'dev', teams: [], team_admins: [], admin: false, manage_admins: false, settings: {}, invited_by: initech.first.uuid, created_at: secs(ago(0, 5)), expires_at: secs(ago(-13)), status: 'pending', accepted_by: null });
  for (const o of orgs.all.values()) { for (const i of o.invites) i.acceptance_url = `https://organizations.test/invite/${i.id}`; o.events.sort((a, b) => a.occurred_at - b.occurred_at); o.events.forEach((e, i) => { e.id = String(i + 1).padStart(8, '0'); }); }
  for (const [id, name] of [['si:scout', 'Scout'], ['si:nova', 'Nova']]) { const a = add(id, name, '', { custodian: dev.uuid }); accounts.newKey(a.uuid); }

  // What they said to each other, minutes ago.
  const h = 60;
  dms.talk('c:dev.acme', 'c:ana.acme', [['c:ana.acme', 'Morning! Did you see what Atlas made of the launch page?', 190], ['c:dev.acme', 'Just now. The second one is lovely.', 186], ['c:ana.acme', 'I’ll ask Bo to polish it today.', 12], ['c:ana.acme', 'Can you look at the invitations before noon?', 9]], { unread: 2 });
  dms.talk('c:dev.acme', 'si:pebble.acme', [['c:dev.acme', 'What is open from yesterday?', 75], ['si:pebble.acme', 'Two things: the printer order waits for your yes, and Theo asked for the customer list. I can do both once you say so.', 74], ['c:dev.acme', 'Order the printer. I’ll talk to Theo.', 70], ['si:pebble.acme', 'Ordered. It arrives on Tuesday.', 68]]);
  dms.talk('c:dev.acme', 'si:atlas.acme', [['c:dev.acme', 'Show me two ideas for the launch page.', 26 * h], ['si:atlas.acme', 'Here are two: one leads with the product, the other with a customer’s story. I’d take the second.', 25.9 * h]], { unread: 1 });
  dms.talk('c:ana.acme', 'si:pebble.acme', [['c:ana.acme', 'Remind everyone about Friday.', 30 * h], ['si:pebble.acme', 'Done. Six people have it.', 29.9 * h]]);
  dms.talk('c:bochen.acme', 'si:atlas.acme', [['c:bochen.acme', 'Make the headline shorter, please.', 5 * h], ['si:atlas.acme', '“Made by hand, kept for years.” Seven words less.', 4.9 * h]], { unread: 1 });
  dms.talk('c:theo.acme', 'si:pebble.acme', [['c:theo.acme', 'Can I have the customer list?', 20 * h], ['si:pebble.acme', 'Dev decides that. I’ve asked.', 19.9 * h]]);
  dms.talk('c:mila.acme', 'si:quill.acme', [['c:mila.acme', 'Draft the newsletter.', 9 * h], ['si:quill.acme', 'It’s in the shared folder, with three subject lines to choose from.', 8.8 * h]]);
  dms.talk('c:dev', 'si:scout', [['c:dev', 'Any news on the flat?', 3 * h], ['si:scout', 'Two new ones today. The one by the park has a balcony.', 2.9 * h]], { unread: 1 });
  dms.talk('c:dev', 'c:ana', [['c:ana', 'Dinner on Saturday?', 50 * h], ['c:dev', 'Yes!', 49 * h]]);
  dms.talk('c:sam', 'si:quill.acme', [['c:sam', 'Hi, Mila said you can help with the brochure.', 27 * h], ['si:quill.acme', 'I can. Send me the text when it’s ready.', 26.8 * h]]);
  // The same person writes to Dev's two accounts: two chats.
  dms.talk('c:sam', 'c:dev.acme', [['c:sam', 'The brochure is on its way to Quill.', 6 * h], ['c:dev.acme', 'Thank you, Sam.', 5.5 * h]]);
  dms.talk('c:sam', 'c:dev', [['c:sam', 'Are you coming climbing tonight?', 2 * h]]);
  dms.of('c:dev').convs.get(['c:sam', 'c:dev'].sort().join('::')).unread = 1;
  dms.talk('c:dev.globex', 'c:lee.globex', [['c:lee.globex', 'Welcome to Globex!', 11 * 24 * h], ['c:dev.globex', 'Glad to be here.', 11 * 24 * h - 5]]);
  const launch = dms.group('g:launch', 'Launch', ['c:dev.acme', 'c:ana.acme', 'c:bochen.acme', 'si:atlas.acme']);
  launch.say('c:ana.acme', 'Page, newsletter, invitations: one each?', 8 * h);
  launch.say('c:bochen.acme', 'I take the page.', 7.5 * h);
  launch.say('c:dev.acme', 'Invitations are mine.', 7.4 * h);
  dms.answers = (silicon, text) => `${accounts.get(silicon)?.display_name || silicon} here. You said: “${String(text).slice(0, 120)}”. Nobody thinks behind this: it is a stand-in.`;
}

// What Beetle has in its files when these people have used it for a month.
export function files({ accounts, orgs, dir, url }) {
  const put = (file, v) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), JSON.stringify(v), { mode: 0o600 }); };
  const a = (id) => accounts.get(id);
  const who = (id) => ({ uuid: a(id).uuid, id, name: a(id).display_name });
  const team = (org, name) => [...orgs.get(org).teams.values()].find((t) => t.name === name).id;
  const sessions = {};
  const n = {};
  for (const [id, [kind, agent], days, hours] of SIGNED_IN) {
    const k = n[id] || 0;
    n[id] = k + 1;
    const app = /^Beetle\w+\/([\d.]+)/.exec(agent)?.[1] || null;
    const { email, about, custodian, ...account } = a(id);
    sessions[sidOf(id, k)] = { account, mode: 'interface', tokens: { ...accounts.tokens(a(id).uuid), refreshed_at: Date.now() }, created_at: ago(days), seen_at: ago(0, hours), device: { kind, app, agent } };
  }
  put('sessions.json', sessions);
  // Noor signs in for the first time, and Sam came by a link to one silicon. Everybody else uses Beetle already.
  const chose = { 'c:noor': null, 'c:sam': 'guest', 'c:rosa': 'individual' };
  put('people.json', Object.fromEntries(Object.keys(n).map((id) => [a(id).uuid, { id, ...(id.includes('.') ? { file: `c_${id.slice(2)}`, chose: 'organization' } : { chose: id in chose ? chose[id] : 'individual' }), at: ago(30) }])));

  for (const [key, name, plugins] of [['c:dev', 'c_dev', ['claude']], ['org:acme', 'o_acme', ['claude', 'codex']], ['org:globex', 'o_globex', ['claude']]]) {
    put(`records/homes/${name}.json`, { carbon: key, created_at: ago(30), had: true, labels: key === 'org:acme' ? { claude: 'Acme’s Claude' } : {}, fake: plugins.map((id) => ({ id, plugin: { claude: 'claude-code', codex: 'codex' }[id], connected: true, created_at: ago(29) })) });
  }
  const silicon = (handle, description, { owner = 'c:dev', maker, use, guests, open, days = 20 } = {}) => {
    const acc = a(`si:${handle}`);
    const token = `bif_${crypto.createHash('sha256').update(handle).digest('hex').slice(0, 48)}`;
    const home = owner.startsWith('org:') ? `o_${owner.slice(4)}` : `c_${owner.slice(2)}`;
    put(`records/silicons/${handle}/spec.json`, {
      version: 1, handle, id: `si:${handle}`, uuid: acc.uuid, displayName: acc.display_name, description, dir: path.join('homes', home, 'silicons', handle), pfp: null, pfpSeed: uuidOf(`face ${handle}`),
      owner, ...(maker ? { maker: who(maker), use: { who: null, teams: [], people: [], ...use }, open: !!open } : { ownerUuid: a(owner).uuid }), ...(guests ? { guests } : {}),
      createdAt: ago(days), stage: 'deployed', desired: 'running', deployedAt: ago(days), base: null, entry: 'main', isis: [], genes: [], apps: ['write', 'present'], omni: { mode: 'home', models: [{ name: 'claude' }], default: 'claude' }, stream: true, fileMode: 'managed', models: [], updatedAt: ago(days),
    });
    const login = { silicon: `si:${handle}`, handle, carbon: maker ? null : owner, url, token };
    put(`records/silicons/${handle}/interface.json`, login);
    put(`logins/${handle}.json`, login);
  };
  silicon('scout', 'Looks for a flat.', { days: 38 });
  silicon('nova', 'Plans the week.', { days: 33 });
  silicon('pebble.acme', 'Keeps the office going.', { owner: 'org:acme', maker: 'c:dev.acme', days: 26 });
  silicon('atlas.acme', 'Designs pages and pictures.', { owner: 'org:acme', maker: 'c:ana.acme', use: { who: 'chosen', teams: [team('acme', 'Design')] }, days: 21 });
  silicon('ledger.acme', 'Keeps the books.', { owner: 'org:acme', maker: 'c:omar.acme', use: { who: 'chosen', people: [a('c:mila.acme').uuid] }, days: 18 });
  silicon('quill.acme', 'Writes the newsletter and the brochures.', { owner: 'org:acme', maker: 'c:mila.acme', guests: ['c:sam'], days: 8 });
  silicon('juniper.globex', 'Reads papers.', { owner: 'org:globex', maker: 'c:lee.globex', days: 40 });
  silicon('vault.globex', 'Keeps what nobody else should read.', { owner: 'org:globex', maker: 'c:lee.globex', use: { who: 'chosen' }, days: 40 });

  put('orgs/acme.json', {
    v: 1, org_id: 'acme', use: 'everyone', guests: 'managers', at: ago(9), by: { uuid: a('c:dev.acme').uuid, id: 'c:dev.acme' },
    rights: { home: { teams: [team('acme', 'Operations')], people: [] }, usage: { teams: [], people: [] }, configure: { teams: [], people: [] }, make: { teams: [team('acme', 'Operations')], people: [], by: { [team('acme', 'Operations')]: who('c:dev.acme') } } },
  });
  const link = (k, by, more) => ({ id: `1${k}`.padEnd(12, '0'), token: uuidOf(`link ${k}`).replace(/-/g, '').padEnd(40, '0'), org: 'acme', by: who(by), teams: [], ask: false, max: null, used: 0, ends_at: ago(-6), off: false, made_at: ago(1), joined: [], ...more });
  const links = [
    link('a', 'c:dev.acme', { teams: [team('acme', 'Design')], max: 10, used: 3 }), link('b', 'c:ana.acme', { ask: true, ends_at: null, made_at: ago(5) }), link('c', 'c:omar.acme', { made_at: ago(3) }),
    link('d', 'c:ana.acme', { max: 2, used: 2, made_at: ago(8) }), link('e', 'c:dev.acme', { ends_at: ago(2), made_at: ago(9) }),
  ];
  put('org-links.json', { links, asked: [{ id: 'cccccccccc01', link: links[1].id, org: 'acme', who: { ...who('c:rosa'), pfp: null }, handle: 'rosa', note: 'I start on Monday, with Inès.', teams: [], at: ago(0, 3) }] });
  put('invites.json', {
    version: 1,
    invites: [
      { id: 'dddddddddd01', token: uuidOf('quill link').replace(/-/g, '').padEnd(40, '0'), kind: 'link', handle: 'quill.acme', to: null, by: { ...who('c:mila.acme'), pfp: null }, created_at: ago(7), ends_at: ago(-20), max: 5, used: 1, ask: true },
      { id: 'dddddddddd02', token: uuidOf('scout link').replace(/-/g, '').padEnd(40, '0'), kind: 'link', handle: 'scout', to: null, by: { ...who('c:dev'), pfp: null }, created_at: ago(20) },
    ],
    guests: { 'quill.acme': { 'c:sam': { name: 'Sam Okoye', pfp: null, since: ago(6), via: 'link', by: who('c:mila.acme') } } },
    asked: [],
  });
  put('notify/c_dev.globex.json', { mute: { until: null, calls: true }, quiet: null });

  // A month of use: who, on what, with which silicons, and how much on a busy day.
  const uses = [
    ['c:dev.acme', ['web', 'mac'], { 'pebble.acme': 9, 'atlas.acme': 4, 'ledger.acme': 2 }, 30], ['c:ana.acme', ['mac', 'iphone'], { 'atlas.acme': 12, 'pebble.acme': 6 }, 28], ['c:bochen.acme', ['windows'], { 'atlas.acme': 15, 'pebble.acme': 2 }, 25],
    ['c:ines.acme', ['mac'], { 'pebble.acme': 8 }, 22], ['c:theo.acme', ['android'], { 'pebble.acme': 3 }, 20], ['c:mila.acme', ['web'], { 'quill.acme': 11, 'ledger.acme': 5, 'pebble.acme': 2 }, 9],
  ];
  for (let d = 29; d >= 0; d -= 1) {
    const day = ago(d).slice(0, 10);
    const weekend = [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay());
    const lines = [];
    for (const [id, devices, silicons, since] of uses) {
      if (d >= since || dice(`${id}${day}`) < (weekend ? 0.8 : 0.12)) continue;
      const device = devices[dice(`${day}${id}`) > 0.6 ? devices.length - 1 : 0];
      const app = device === 'web' ? null : '1.4.0';
      const first = `${day}T0${6 + Math.floor(dice(`f${id}${day}`) * 3)}:${10 + Math.floor(dice(`g${id}${day}`) * 49)}:00.000Z`;
      const last = new Date(Math.min(Date.parse(`${day}T1${4 + Math.floor(dice(`l${id}${day}`) * 5)}:${10 + Math.floor(dice(`m${id}${day}`) * 49)}:00.000Z`), Date.now() - 600000)).toISOString();
      if (last < first) continue;
      lines.push({ who: id, uuid: a(id).uuid, device, app, silicon: null, sent: 0, got: 0, calls: 0, seconds: 0, first, last });
      for (const [h, most] of Object.entries(silicons)) {
        if (Date.parse(day) < Date.parse(JSON.parse(fs.readFileSync(path.join(dir, 'records/silicons', h, 'spec.json'), 'utf8')).createdAt) - DAY) continue;
        const sent = Math.round(dice(`${id}${day}${h}`) * most);
        if (!sent) continue;
        const calls = dice(`c${id}${day}${h}`) > 0.85 ? 1 : 0;
        lines.push({ who: id, uuid: a(id).uuid, device, app, silicon: h, sent, got: sent + Math.round(dice(`r${id}${day}${h}`) * 2), calls, seconds: calls * (60 + Math.round(dice(`s${id}${day}${h}`) * 600)), first, last });
      }
    }
    fs.mkdirSync(path.join(dir, 'org-activity', 'acme'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'org-activity', 'acme', `${day}.jsonl`), lines.map((l) => `${JSON.stringify(l)}\n`).join(''));
  }
  const log = [
    [30, 'c:dev.acme', 'org.made', 'Dev Marlow made Acme in Beetle.'], [26, 'c:dev.acme', 'silicon.made', 'Dev Marlow made Pebble.', { silicon: 'pebble.acme', uuid: a('si:pebble.acme').uuid }], [21, 'c:ana.acme', 'silicon.made', 'Ana Ruiz made Atlas.', { silicon: 'atlas.acme', uuid: a('si:atlas.acme').uuid }],
    [21, 'c:ana.acme', 'silicon.who', 'Ana Ruiz set who can use Atlas: Design.', { silicon: 'atlas.acme' }], [18, 'c:omar.acme', 'silicon.made', 'Omar Haddad made Ledger.', { silicon: 'ledger.acme', uuid: a('si:ledger.acme').uuid }], [18, 'c:omar.acme', 'silicon.who', 'Omar Haddad set who can use Ledger: Mila Novak.', { silicon: 'ledger.acme' }],
    [9, 'c:dev.acme', 'settings.rights', 'Dev Marlow set who may make silicons: Operations.', { right: 'make' }], [9, 'c:dev.acme', 'settings.guests', 'Dev Marlow set who may let guests in: whoever manages the silicon.'],
    [8, 'c:mila.acme', 'silicon.made', 'Mila Novak made Quill in Dev Marlow’s name.', { silicon: 'quill.acme', uuid: a('si:quill.acme').uuid, person: a('c:dev.acme').uuid }], [7, 'c:mila.acme', 'link.silicon', 'Mila Novak made a link that lets people in to Quill.', { silicon: 'quill.acme' }],
    [6, 'c:mila.acme', 'guest.in', 'Sam Okoye came in by Mila Novak’s link, to Quill.', { silicon: 'quill.acme' }], [5, 'c:ana.acme', 'link.made', 'Ana Ruiz made a link that lets people in.', { link: links[1].id }], [4, 'c:ana.acme', 'silicon.log', 'Ana Ruiz opened Pebble’s work log.', { silicon: 'pebble.acme' }],
    [2, 'c:dev.acme', 'signed_out', 'Dev Marlow signed Theo Park out on Chrome on Windows.', { person: a('c:theo.acme').uuid }], [1, 'c:dev.acme', 'link.made', 'Dev Marlow made a link that lets people in to Design.', { link: links[0].id }],
  ];
  fs.mkdirSync(path.join(dir, 'org-log', 'acme'), { recursive: true });
  log.forEach(([days, by, what, text, about = {}], i) => { const at = ago(days, -i * 0.1); fs.appendFileSync(path.join(dir, 'org-log', 'acme', `${at.slice(0, 7)}.jsonl`), `${JSON.stringify({ id: `e${String(i).padStart(3, '0')}`, at, by: who(by), what, about, text })}\n`); });
}

// What is asked once Beetle runs: how each organization looks, and two silicons wished for.
export async function begin(world) {
  for (const id of ['c:dev.acme', 'c:ana.acme', 'c:bochen.acme', 'c:theo.acme', 'c:ines.acme', 'c:mila.acme', 'c:dev.globex']) await world.as(id, 'GET', '/api/org');
  await world.as('c:theo.acme', 'POST', '/api/org/silicon-requests', { name: 'Scribe', about: 'Writes down what customers ask, every evening.' });
  await world.silicon('pebble.acme', 'POST', '/silicon-requests', { name: 'Porter', about: 'Takes deliveries and tells who they are for.', why: 'I spend an hour a day on parcels.' });
}
