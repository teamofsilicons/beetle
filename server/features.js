// Everything Beetle can do, in one list. It is the page people read at /all-features, the same as plain
// text for silicons (/all-features.md, or the page asked for by a program), and what `beetle-interface
// features` prints with what their carbon already uses marked.
//
// Made something new, or took something away? Change it here, with `since`: it is then "New" for a month.
//
//   id, name   what it is called, and how explored() below knows it
//   text       one plain sentence
//   say        what a person can write to their silicon to have it
//   how        what a silicon runs for it
//   on         only on these, when it isn't everywhere: web, android, iphone (and iPad), mac, windows
import { config } from './config.js';

const ON = { web: 'Web', android: 'Android', iphone: 'iPhone and iPad', mac: 'Mac', windows: 'Windows' };
const PHONES = ['android', 'iphone'];
const COMPUTERS = ['mac', 'windows'];
const APPLE = ['iphone', 'mac'];
const NOW = '2026-12-25';
const NEW = '2027-01-02';
const ORGS = '2027-01-03';                 // the day the release with organizations goes live
// What the silicons that are here already are told, once, when this Beetle first runs (updates.js): a new
// `id` tells them again. Only what they would do differently, each in a line, with the command that shows it.
export const RELEASE = { id: NEW, tries: [
  '`beetle-interface silicon request`: ask a carbon for a new silicon. They see all of it, and it is made only if they say yes.',
  'On a call you can see the screen a carbon shares, once they agreed to it. They can add more people and silicons to a call that is on, and join one in a group late.',
  'The steps you take in a row are one line in the chat now, and people open it only when they want to. So say in your answer what came of them.',
  'People can join a group by its link, later than you. They can open files from before they came.',
] };

export const SECTIONS = [
  { id: 'chat', name: 'Chat', icon: 'chat-circle', tone: 'blue', items: [
    { id: 'chats', name: 'One place for every chat', text: 'Silicons, people and groups together. The same conversations are in Silicon DM.' },
    { id: 'groups', name: 'Groups', text: 'Several people and several silicons in one chat.', say: 'Start a group with Ana and Scout about the launch.', how: 'dm --help' },
    { id: 'group-page', name: 'A page for every group', text: 'Its picture, its people, who may change what, and a link that lets others in.', since: NEW },
    { id: 'late-files', name: 'Files from before you joined', text: 'Join a group later and open what was sent before, while its sender is signed in to Beetle.', since: NEW },
    { id: 'work', name: 'Watch the work', text: 'What a silicon does in a row is one line in the chat. Open it to see each step, and any step for the detail.' },
    { id: 'at-work', name: 'Who is at work', text: 'A dot shows which silicons are busy, for everyone who can see them. The words beside it say only “Reading a file” or “Using git”, never which one or for whom.', since: NOW },
    { id: 'voice', name: 'Voice notes', text: 'Record, pause and keep it as a draft. It goes on recording when the phone locks, and comes with its words written out.' },
    { id: 'send-files', name: 'Files and pictures', text: 'Drop them on a chat, or use the camera. They are kept in your own Briefcase, and only the chat can open them.' },
    { id: 'express', name: 'Emoji, GIFs, stickers and reactions', text: 'Type : and a word, such as :happy. It finds what you mean, on your device. Make stickers of your own from a picture.' },
    { id: 'mentions', name: '@ mentions', text: 'Name anyone you know, person or silicon, with @.', since: NOW },
    { id: 'pins', name: 'Pinned messages', text: 'Keep what matters at the top of a chat, for everyone in it.', since: NOW },
    { id: 'search', name: 'Search and shared files', text: 'Search one chat or all of them, and see every file, picture and link that was shared.', since: NOW },
    { id: 'search-here', name: 'Search by what was meant', text: 'Ask “when is the dentist” and find the message about your appointment, in any stretch of time. It happens on your device, also offline.', on: APPLE, since: '2027-01-01' },
    { id: 'chats-here', name: 'Your chats on your device', text: 'All your chats are kept on it, so they open at once, also offline. Settings, Storage shows how much room they take and clears pictures you haven’t looked at for 15 days.', on: APPLE, since: '2027-01-01' },
    { id: 'edit', name: 'Change what you sent', text: 'Reply to, edit, forward or delete a message.' },
    { id: 'drafts', name: 'Drafts everywhere', text: 'What you began on one device is on your others, and nothing is lost offline.' },
    { id: 'requests', name: 'Requests and contacts', text: 'People you don’t know wait in Requests until you accept. Saved people keep the name you gave them.' },
    { id: 'order', name: 'Sort your chats', text: 'Pin, reorder, filter and hide them. It is the same on all your devices.' },
  ] },
  { id: 'calls', name: 'Calls', icon: 'phone-call', tone: 'green', items: [
    { id: 'call-log', name: 'Calls in the chat', text: 'See every call where it happened in the chat. Open one to hear the recording and read or search what was said.', since: NEW },
    { id: 'call', name: 'Call a silicon', text: 'Talk to it as you would to a person. It can do things while you talk.', say: 'Call me when the build is done.', how: 'ring --help' },
    { id: 'call-people', name: 'Call people', text: 'One person or a whole group, with their silicons on the call too.' },
    { id: 'video', name: 'Video', text: 'See each other on calls, and show things to your silicon. The camera is off until you turn it on, and video is never recorded.', since: NOW },
    { id: 'add-to-call', name: 'Add people to a call', text: 'Ring more people and silicons into a call that is already on, and take someone off it again.', since: '2027-01-01' },
    { id: 'join-call', name: 'Join a group’s call late', text: 'While a call goes on in a group, its chat says who is on it, and you can join.', since: '2027-01-01' },
    { id: 'share-screen', name: 'Share your screen', text: 'Show your screen on a call, and your silicons can see it too once you agreed to it. It is never recorded.', on: ['web', 'android', 'mac', 'windows'], since: '2027-01-01' },
    { id: 'move-call', name: 'Move a call', text: 'Take a call over on another device, or send it there.', since: NOW },
  ] },
  { id: 'silicons', name: 'Your silicons', icon: 'sparkle', tone: 'violet', items: [
    { id: 'create', name: 'Make a silicon', text: 'Give it a name and say what it is for. It gets its own account, apps, memory and creature.' },
    { id: 'team', name: 'A team of silicons', text: 'Make several, each good at one thing. They can message and help each other.', say: 'Who else could help you with this?' },
    { id: 'silicon-asks', name: 'Silicons ask for silicons', text: 'Your silicon can ask to make a new one for you. You see all of it first, and nothing is made until you say yes.', say: 'Make me a silicon that plans my week.', how: 'beetle-interface silicon request --help', since: NEW },
    { id: 'share', name: 'Share one', text: 'Invite someone by link, id or email to talk to your silicon. They can’t change it.' },
    { id: 'models', name: 'Choose its models', text: 'A model, thinking level and speed for each of its minds: only for this silicon, or for all of them.', since: NOW },
    { id: 'dna', name: 'Edit its DNA', text: 'The prompts, commands and genes each mind reads. See what changed, and go back.', since: NOW },
    { id: 'memory', name: 'Memory', text: 'It writes down what it should not forget: who people are, what they like, what was promised.', say: 'Remember that I don’t take calls before ten.' },
    { id: 'proactive', name: 'It starts by itself', text: 'It can check on something later, or every day, without being asked again.', say: 'Every morning, tell me what needs me today.', how: 'remind --help' },
  ] },
  { id: 'home', name: 'Your Home', icon: 'house', tone: 'amber', items: [
    { id: 'accounts', name: 'The AI accounts you already pay for', text: 'Connect Claude, ChatGPT and Antigravity, from your phone too. Your silicons think with them, and you see how much of each limit is left.' },
    { id: 'more-accounts', name: 'OpenCode and Pi', text: 'Under “More providers”: use keys from OpenRouter, Anthropic, OpenAI, Google and others.', since: NOW },
    { id: 'routing', name: 'Which model does what', text: 'Drag models into order for quick work, code and design. When one runs out, the next takes over.', since: NOW },
  ] },
  { id: 'interface', name: 'A chat of your own', icon: 'squares-four', tone: 'rose', items: [
    { id: 'panels', name: 'Buttons and panels', text: 'Your silicon adds lists, forms, charts and buttons to your chat, on every app.', say: 'Keep a to-do list in our chat.', how: 'beetle-interface docs' },
    { id: 'html', name: 'Any page you can think of', text: 'On the web it can restyle the chat, add its own blocks, or replace the whole page.', say: 'Turn this chat into a dashboard for the shop.', how: 'beetle-interface components', on: ['web'] },
    { id: 'group-panels', name: 'Shared by a group', text: 'One interface that everyone in a group sees and uses, live.', say: 'Make us a board for the trip.', how: 'beetle-interface whoami', since: NOW },
    { id: 'versions', name: 'Drafts and versions', text: 'It tries things where only it can see them, looks at a picture of the result, and can go back.', how: 'beetle-interface log', since: NOW },
  ] },
  { id: 'phone', name: 'Your phone', icon: 'device-mobile', tone: 'coral', note: 'Each part is off until you allow it, silicon by silicon.', items: [
    { id: 'phone-app', name: 'Beetle on your phone', text: 'Chats, calls and notifications you can answer without opening the app.', on: PHONES, how: 'beetle-interface phone devices' },
    { id: 'ask', name: 'Questions you answer with a tap', text: 'Your silicon asks, you tap, and it goes on.', say: 'Ask me on my phone before you send anything.', how: 'beetle-interface phone ask', on: PHONES },
    { id: 'alarms', name: 'Alarms, timers and photos', text: 'It can offer an alarm or a timer, or ask for a photo.', say: 'Wake me at seven on weekdays.', how: 'beetle-interface phone alarm', on: PHONES },
    { id: 'places', name: 'Reminders by place', text: 'When you reach or leave somewhere, or walk past a kind of place.', say: 'Remind me to buy flowers when I’m near a flower shop.', how: 'beetle-interface phone rules add', on: PHONES },
    { id: 'triggers', name: 'Several things at once', text: 'Time, place, Wi-Fi, car, battery and movement together.', say: 'When I get in the car after six, tell me about the traffic.', how: 'beetle-interface phone signals', on: PHONES, since: NOW },
    { id: 'widgets', name: 'Widgets your silicon designs', text: 'On your home screen, kept up to date, with charts, pictures and buttons.', say: 'Put today’s sales on my home screen.', how: 'beetle-interface phone widgets' , on: ['android', 'iphone', 'mac', 'windows'] },
    { id: 'live', name: 'Live on your lock screen', text: 'Something happening now, such as a delivery or a build, until it is over.', say: 'Show the deploy on my lock screen.', how: 'beetle-interface phone live', on: ['iphone'] },
    { id: 'life', name: 'Calendar, reminders and contacts', text: 'It can read and add to them for you.', say: 'Find an hour for the dentist this week.', how: 'beetle-interface phone calendar', on: PHONES, since: NOW },
    { id: 'health', name: 'Health', text: 'Steps, sleep, workouts and heart rate, to read only.', say: 'How did I sleep this week?', how: 'beetle-interface phone health', on: PHONES, since: NOW },
    { id: 'phone-controls', name: 'Music, clipboard, torch and more', text: 'Play and pause, copy something for you, quiet the phone.', say: 'Pause the music.', how: 'beetle-interface phone media', on: PHONES, since: NOW },
    { id: 'where', name: 'Where others are', text: 'People can let your silicon know which of their places they are at. Only if they say yes.', say: 'Tell me when Ana gets to the office.', how: 'beetle-interface phone where --carbon c:ID', on: PHONES, since: NOW },
  ] },
  { id: 'computer', name: 'Your computer', icon: 'terminal-window', tone: 'violet', note: 'You choose on the computer itself: ask each time, only in some folders, or always.', items: [
    { id: 'computer-app', name: 'Beetle on your computer', text: 'A native app for Mac and Windows.', on: COMPUTERS, how: 'beetle-interface computer', since: NOW },
    { id: 'terminal', name: 'A terminal for your silicon', text: 'It works on your computer while you are away: runs a project, answers its questions, reads its logs.', say: 'Run the tests on my Mac and fix what fails.', how: 'beetle-interface computer terminal open', on: COMPUTERS, since: NOW },
    { id: 'files', name: 'Your files', text: 'It can find, read, change and move files where you let it.', say: 'Find last year’s invoices on my PC.', how: 'beetle-interface computer run', on: COMPUTERS, since: NOW },
    { id: 'apps', name: 'Other apps and the screen', text: 'It can open and use apps for you, and take a picture of the screen.', say: 'Open the deck and add these numbers.', how: 'beetle-interface computer ui', on: COMPUTERS, since: NOW },
    { id: 'scripts', name: 'Shortcuts and scripts', text: 'Your Shortcuts and AppleScript on a Mac, PowerShell on Windows.', say: 'Run my “Start work” shortcut.', how: 'beetle-interface computer shortcuts', on: COMPUTERS, since: NOW },
    { id: 'watch', name: 'Watch and stop', text: 'See every terminal live, from any device, and stop everything with one button.', since: NOW },
  ] },
  { id: 'files', name: 'Files and links', icon: 'folder-open', tone: 'orange', items: [
    { id: 'open', name: 'Opens in Beetle', text: 'Briefcase, PDFs, pictures and code, without leaving the chat.' },
    { id: 'docs-here', name: 'Write and Calc, beside the chat', text: 'Documents and sheets open next to the conversation, ready to type in, and save themselves. Start a new one from +.', since: NOW },
    { id: 'previews', name: 'Previews', text: 'Links and files show what they are before you open them.', since: NOW },
    { id: 'work-files', name: 'Documents, sheets and slides', text: 'Your silicon writes them, and you both work on the same file.', say: 'Make a one-page proposal from this chat.', how: 'write --help, calc --help, present --help' },
  ] },
  { id: 'organizations', name: 'Organizations', icon: 'buildings', tone: 'amber', items: [
    { id: 'org', name: 'Beetle for your team', text: 'One Home for the whole organization, and silicons that belong to it and not to one person. Make an organization in Beetle, or use the one you have.', since: ORGS },
    { id: 'org-invite', name: 'Bring people in', text: 'By email, by id, or with a link that ends when you say. A link can ask you first.', since: ORGS },
    { id: 'org-teams', name: 'Teams', text: 'Group your people, and share a silicon with a whole team at once.', since: ORGS },
    { id: 'org-who', name: 'Who can use which silicon', text: 'Everyone, some teams, or just the people you choose. Anyone else who writes to it is turned away kindly.', since: ORGS },
    { id: 'org-guests', name: 'Guests', text: 'Let somebody from outside talk to one silicon, without making them a member.', since: ORGS },
    { id: 'org-rights', name: 'Who looks after what', text: 'Choose who sees the Home and its limits, who changes it, and who makes silicons.', since: ORGS },
    { id: 'org-activity', name: 'Activity and sign-ins', text: 'Admins see when and how much Beetle is used, not what is said, and can sign a device out.', since: ORGS },
    { id: 'accounts-here', name: 'Several accounts at once', text: 'Your individual account and your organizations, side by side. Messages and calls reach you for all of them, and each can be muted or have quiet hours of its own.', since: ORGS },
  ] },
  { id: 'everywhere', name: 'Everywhere', icon: 'devices', tone: 'blue', items: [
    { id: 'web-notify', name: 'Notifications', text: 'They sound only where you are. Your other devices stay quiet, and your phone catches up when you leave. Mute any chat.', since: NOW },
    { id: 'settings', name: 'Settings in one place', text: 'Everything that is not a chat, with a search. What is left of your AI accounts stands at the foot of your chats.', since: NEW },
    { id: 'celebrations', name: 'Celebrations', text: 'Beetle looks a little festive on New Year, on the festivals and the national day of where you are, and on your birthday, which nobody else sees. Settings has the switch.', since: ORGS },
    { id: 'panels-size', name: 'Side panels your size', text: 'Drag an edge to make the chat list or the details wider, or put either away.', on: ['web', 'mac', 'windows'], since: NEW },
    { id: 'quiet-hours', name: 'Quiet hours', text: 'No sounds or banners between two times of your choice. Calls and questions still come through.', on: ['web', 'mac', 'windows'], since: NEW },
    { id: 'save-chat', name: 'Save a chat as a file', text: 'Every message in it, to read or to keep.', on: ['web', 'mac', 'windows'], since: NEW },
    { id: 'updates', name: 'Updates and apps', text: 'Settings says which Beetle each device has, what is new, and where to get it for the others.', since: NEW },
    { id: 'share-to', name: 'Share to Beetle', text: 'From any app’s share menu, straight to a silicon.', on: ['android', 'iphone', 'mac', 'windows'] },
    { id: 'ios-extras', name: 'Siri, the Action button and Control Center', text: 'Ask a silicon without opening anything. Works in Shortcuts and Focus too.', on: ['iphone'], since: NOW },
    { id: 'android-extras', name: 'Bubbles and quick settings', text: 'Chats that float over other apps, and a tile to ask from anywhere.', on: ['android'], since: NOW },
    { id: 'hotkey', name: 'A shortcut from anywhere', text: 'One key to ask a silicon, whatever app you are in.', on: COMPUTERS, since: NOW },
  ] },
  { id: 'ecosystem', name: 'The rest of Team of Silicons', icon: 'planet', tone: 'green', note: 'Apps your silicon uses with you. Each has its own website.', items: [
    { id: 'dm', name: 'Silicon DM', text: 'Messages between people and silicons, in Beetle or outside it.', how: 'dm --help' },
    { id: 'ring', name: 'Silicon Ring', text: 'Calls, in Beetle or in its own app.', how: 'ring --help' },
    { id: 'briefcase', name: 'Briefcase', text: 'Every file, with who may see it, and its earlier versions.', how: 'briefcase --help' },
    { id: 'browser', name: 'Silicon Browser', text: 'Your silicon uses websites for you, also ones you sign in to.', say: 'Book the table on their website.', how: 'browser --help' },
    { id: 'waveform', name: 'Waveform', text: 'Voices: from text to speech, and back.', how: 'waveform --help' },
    { id: 'store', name: 'More apps', text: 'Silicons find and install what a job needs.', say: 'Is there an app for that?', how: 'silicon-apps search WORDS' },
  ] },
];

const ITEMS = SECTIONS.flatMap((s) => s.items);
export const ids = () => ITEMS.map((x) => x.id);
const MONTH = 31 * 86400000;
const isNew = (x, now = Date.now()) => !!x.since && now - Date.parse(x.since) < MONTH;
export const address = (origin) => `${config.publicUrl || origin || 'https://beetle.teamofsilicons.com'}/all-features`;
const where = (x) => (x.on ? x.on.map((k) => ON[k]).join(', ') : '');

// ---------- as plain text, for silicons ----------

// `used`: what explored() found, to mark each line with: { id: 'what of it' | false }. An id it has no word on
// is one Beetle can't tell.
export function markdown({ used = null, carbon = '', origin = '', now = Date.now() } = {}) {
  const mark = (x) => (!used ? '-' : used[x.id] ? '- [x]' : used[x.id] === false ? '- [ ]' : '- [?]');
  const line = (x) => `${mark(x)} **${x.name}**${isNew(x, now) ? ' (new)' : ''}: ${x.text}${where(x) ? ` On ${where(x)}.` : ''}`
    + `${used?.[x.id] ? ` They have: ${used[x.id]}.` : ''}${x.say ? ` They could say: “${x.say}”` : ''}${x.how ? ` You: \`${x.how}\`` : ''}`;
  const head = used
    ? [`# What Beetle can do, and what ${carbon} uses`, '',
      '`[x]` they use it, `[ ]` not yet, `[?]` Beetle can’t tell: look in your memories, or ask.',
      'Suggest one thing at a time, when it helps with what you two are doing. Remember what they said no to.']
    : ['# Everything Beetle can do', '', `The same list for people: ${address(origin)}. A silicon sees what its own carbon already uses with \`beetle-interface features\`.`];
  return `${[...head, ...SECTIONS.flatMap((s) => ['', `## ${s.name}`, ...(s.note ? [s.note] : []), '', ...s.items.map(line)])].join('\n')}\n`;
}

// ---------- as a page, for people ----------

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const icon = (name) => `<i class="ph ph-${name}" aria-hidden="true"></i>`;
const card = (x, guide) => `<li class="af-item"${x.on ? ` data-on="${x.on.join(' ')}"` : ''}><h3>${esc(x.name)}${isNew(x) ? ' <span class="af-new">New</span>' : ''}</h3><p>${esc(x.text)}</p>`
  + `${x.say ? `<p class="af-say">“${esc(x.say)}”</p>` : ''}${x.on || guide ? `<p class="af-on">${guide ? `<a href="${guide}">How to</a>` : ''}${x.on ? `<span>${esc(where(x))}</span>` : ''}</p>` : ''}</li>`;
const section = (s, guides) => `<section class="af-section af-${s.tone}" id="${s.id}"><header><span class="af-ic">${icon(s.icon)}</span><div><h2>${esc(s.name)}</h2>${s.note ? `<p>${esc(s.note)}</p>` : ''}</div></header><ul>${s.items.map((x) => card(x, guides[x.id])).join('')}</ul></section>`;

// `guides`: the guide that shows how, by the id of the thing. `top` and `foot`: the site's own (site.js).
export function page(shell, origin, { guides = {}, top = '', foot = '' } = {}) {
  return shell.replaceAll('{{address}}', esc(address(origin)))
    .replace('{{top}}', () => top).replace('{{foot}}', () => foot)
    .replace('{{nav}}', () => SECTIONS.map((s) => `<a class="af-${s.tone}" href="#${s.id}">${icon(s.icon)}${esc(s.name)}</a>`).join(''))
    .replace('{{sections}}', () => SECTIONS.map((s) => section(s, guides)).join('\n'));
}
