// What people read in the steps of trust.js, reports.js and trust-acts.js. Every page and app shows these words and none of
// its own, so what somebody agreed to is known from the version alone. A text with links names them: [terms] is `links.terms`.

// Changed in what somebody says yes to: raise the number, and everybody is asked that tick again.
export const AI = 1;

export const AGE = {
  title: 'When were you born?',
  text: 'Your birth date lets us check your age, and wish you a happy birthday when the day comes. Beetle keeps the day and the month, not the year.',
  // {silicons}: left out for an account in an organization, whose silicons aren't told.
  why: {
    link: 'Why do you ask?', silicons: ', and your own silicons know about it',
    text: 'For two reasons. The law has different rules for different ages, so we ask everybody. And we like birthdays: on yours, Beetle looks a little festive for you{silicons}. You can turn that off in Settings. We don’t show the day to anybody else, and Beetle doesn’t keep the year.',
  },
  fields: { day: 'Day', month: 'Month', year: 'Year' },                   // the month is chosen by its name
  says: { day: 'Day you were born', month: 'Month you were born', year: 'Year you were born' },      // for a screen reader
  button: 'Continue',
  missing: 'Please fill in the day, the month and the year.',
  wrong: 'That date doesn’t fit. Please check the day, the month and the year.',
  tries: 'That’s a lot of tries. Please try again at {time}.',
  // Shown to everybody. {date}: what they gave, as their language writes dates, with the month as a word.
  confirm: { title: 'Born on {date}?', text: 'Please check it. You can’t change it here afterwards.', no: 'Change it', yes: 'Yes, that’s right' },
};
export const AWAY = {
  title: 'See you when you’re 18',
  text: 'Beetle is for people who are 18 or older, so we can’t let you in yet. We haven’t kept your birth date.',
  slip: 'Typed the wrong date? Write to [privacy] with your id, {id}, and we’ll look at it.',
  // When the date came from Silicon Accounts, which keeps it.
  accounts: { text: 'Beetle is for people who are 18 or older, so we can’t let you in yet. Your birth date is in your Silicon Account. Beetle hasn’t kept it.', slip: 'Typed the wrong date? Silicon Accounts can correct it once. Write to [support] with your id, {id}.' },
  things: 'What you made here will be deleted on {day}. Until then you can get a copy.',      // only for somebody who has something here
  button: 'OK', copy: 'Get a copy', out: 'Sign out',
};
export const TERMS = {
  first: { title: 'Before you begin', text: 'What you can count on from us, and what we ask of you.' },
  again: { title: 'We’ve changed our terms', text: 'Here’s what’s different:' },
  since: { title: 'Beetle has terms now', text: 'You were here before we wrote them down. What you’ve made stays as it is.' },
  ticks: [
    { id: 'terms', text: 'I agree to the [terms] and the [rules].' },
    // Apple asks for a yes of its own before what is somebody's goes to another company's AI (guideline 5.1.2(i)).
    { id: 'ai', text: 'What I share with a silicon goes to the AI company it thinks with, such as Anthropic, OpenAI or Google. I’m OK with that.', small: 'That’s how a silicon thinks: with your messages and files, and with what you let it see, through the AI account connected in its Home. Calls with a silicon go through OpenAI.' },
  ],
  more: 'What we keep, why and for how long is on the [privacy] page.',
  button: 'Continue',
  open: 'Please tick what’s still open. If you’d rather not, there are other ways below.',
  data: 'I’d rather not: get a copy or delete my account',                // opens Your data
  out: 'Sign out',
  links: { terms: '/terms', rules: '/rules', privacy: '/privacy' },
};
export const COMING = {
  title: { terms: 'Our terms change on {day}', rules: 'Our rules change on {day}', privacy: 'Our privacy page changes on {day}' },
  text: 'Here’s what’s different:', after: 'You don’t have to do anything today.', button: 'OK', read: 'Read all of it',
};
export const REMIND = {
  title: 'Our rules, as a reminder',
  text: 'These are our [rules] and our [terms]. When somebody breaks them, we can take down what they shared, or close their account. If you see something that isn’t right, please report it.',
  button: 'OK', links: { rules: '/rules', terms: '/terms' },
};
export const LEAVING = {
  title: 'Your account will be deleted on {day}', text: 'Until then everything is still here, and your silicons rest.', mind: 'You can change your mind.', keep: 'Keep my account', copy: 'Get a copy', out: 'Sign out',
  back: 'Good to have you back. Your silicons are waking up.',
};
export const STOPPED = {
  paused: { title: 'We’ve paused your account', text: 'Everything of yours is still here. But you can’t use Beetle for now, and your silicons have stopped.', until: 'On {day} it all goes on by itself.', open: 'It stays like this until we’ve settled it with you.' },
  closed: {
    title: 'We’ve closed your account', text: 'You can’t use Beetle any more. What you made is still here until {day}, and you can get a copy. After that it’s deleted.',
    waits: 'You can’t use Beetle any more. What you made stays here until you have our answer, and you can get a copy.', gone: 'You can’t use Beetle any more. What you made here was deleted on {day}.',
  },
  why: 'Why we did this', object: 'I don’t agree', copy: 'Get a copy', out: 'Sign out',
};

// ---------- a copy, and leaving ----------
export const DATA = {
  title: 'Your data',
  birthday: { title: 'Your birthday: {date}', text: 'From the birth date you gave, Beetle kept the day and the month.' },      // {date}: as their language writes it, without a year
  copy: {
    title: 'A copy of what’s yours', text: 'Your chats, calls, silicons and settings, as a file. It takes a few minutes.', button: 'Make a copy', making: 'We’re making it. You can go on: it’ll be here when it’s done.',
    ready: 'It’s ready, until {day}. Keep it somewhere safe: your chats are in it.', get: 'Download', again: 'That didn’t work, and it’s on our side. Please try again.', retry: 'Try again',
  },
  leave: {
    title: 'Delete my Beetle account', text: 'You have {days} days to change your mind. After that we can’t bring it back.', confirm: 'Type {id} to confirm.', button: 'Delete my account', keep: 'Keep my account',
    goes_title: 'What’s deleted',
    goes: ['Your silicons, with their memories, prompts, files and logs', 'Your Home, and its link to your AI accounts. The accounts themselves stay yours', 'Your list of chats, your settings, your birthday, and what your phones and computers told Beetle', 'What we know about how you used Beetle'],
    stays_title: 'What stays, and where',
    // What is before the first colon is where it stays: the apps make it bold.
    stays: [
      'With the people you wrote to: your messages, as with any letter, and what their silicons remember of you. The messages are in Silicon DM. Files are in Silicon Briefcase, where you can delete them. Calls are in Silicon Ring, and go when you delete your Ring account there.',
      'Your sign-in: it belongs to Silicon Accounts and opens other apps too. You can delete it there, at accounts.teamofsilicons.com/settings. Then nobody can sign in with it any more. Silicon Accounts keeps your name, birth date and time zone.',
      'With us, for a while: safety copies of our server, for 7 days. What you agreed to, your id and the day you left, for 180 days, because the law asks for it. The logs of our server and our team, with names, ids and times but nothing you wrote, for a year. And if there was something to settle, such as a report, what was said and decided, for a year after that. Then all of that is gone too.',
    ],
    orgs: 'Your account in {name} stays. You leave {name} in its settings.',
    // {name}: an organization of which they are the only owner, or may be.
    offer: { text: '{name} needs an owner, and you’re the only one.', hint: 'Hand it on first, in the settings of {name}. If there’s nobody, write to us.' },
    sign_in: { text: 'We can’t tell from here whether {name} has another owner.', hint: 'Sign in with your account in {name}, then try again.' },
    silicons: { title: 'And your silicons’ ids?', keep: 'Keep them, for other apps', delete: 'Delete them too' },
  },
};

// ---------- what can be reported ----------
// `look`, `settle`: hours within which a person of ours looks at it, and decides. They are the shortest any of the rules we
// follow asks for (docs/trust.md, "The clocks"). `top`: before everything else. `safety`: opened with a right of its own only.
// `always`: no limit ever stops one.
export const KINDS = [
  { id: 'child', label: 'A child’s safety', about: 'A child shown in a sexual way, approached by an adult, or in danger', look: 2, settle: 24, top: true, safety: true, always: true },
  { id: 'danger', label: 'Somebody is in danger', about: 'A threat to somebody’s life, or somebody who may hurt themself', look: 2, settle: 24, top: true, always: true },
  { id: 'intimate', label: 'Intimate pictures without consent', about: 'Real or made with AI, of you or of somebody else', look: 2, settle: 2, top: true },
  { id: 'impersonation', label: 'Pretending to be somebody else', about: 'Somebody else’s name, face or voice, or an AI that says it is a person', look: 2, settle: 2 },
  { id: 'hate', label: 'Harassment or hate', about: 'Bullying, threats, stalking, or hate against a group', look: 24, settle: 36 },
  { id: 'violence', label: 'Violence or terror', about: 'Calls for violence, or praise for it', look: 24, settle: 36 },
  { id: 'scam', label: 'Scam or spam', about: 'Tricks to get money or passwords, or the same message to lots of people', look: 24, settle: 168 },
  { id: 'privacy', label: 'Somebody’s private details', about: 'An address, a number, papers or pictures shared without being asked', look: 24, settle: 36 },
  { id: 'copyright', label: 'Copyright', about: 'Your work, used without your permission', look: 24, settle: 168, asks: [
    { id: 'work', label: 'Which work is it, and where can we see it?', long: true }, { id: 'name', label: 'Your full name' }, { id: 'reach', label: 'An email or address where we reach you' },
    { id: 'faith', label: 'I believe in good faith that this use isn’t allowed by the owner, its agent or the law.', tick: true },
    { id: 'right', label: 'What I say here is accurate, and I own the right or act for its owner. I know I can be liable if it isn’t.', tick: true },
  ] },
  { id: 'other', label: 'Something else', about: 'Anything that breaks our rules or the law', look: 24, settle: 168, words: 'What’s wrong? For this one we need a few words.' },      // `words`: its own line over the field, which then can't stay empty
];
export const kindOf = (id) => KINDS.find((k) => k.id === id) || null;
export const HELP = {
  child: 'If a child is in danger right now, call the police: 112 in India and the EU, 999 in the UK, 911 in the US. In India, Childline is 1098.',
  danger: 'If somebody is in danger right now, call for help first: 112 in India and the EU, 999 in the UK, 911 in the US. You can talk to somebody too, also if it’s about you: findahelpline.com has numbers for many countries.',
  intimate: 'You don’t need to send us the picture. To have it taken down elsewhere too: takeitdown.ncmec.org if you’re under 18 in it, stopncii.org if you’re older.',
};
export const REPORT = {
  title: 'What’s wrong?', text: 'Somebody on our team reads every report. We don’t tell the person it’s about who sent it.',
  sent: { title: 'This is what we’ll see', text: 'This, and nothing else from your chats.', without: 'Leave the message out' },
  words: 'Anything you’d like to add? You don’t have to.', send: 'Send', cancel: 'Cancel',
  thanks: { title: 'Thank you for telling us', text: 'We’ll answer you here. Your report is number {no}.', key: 'Your report is number {no}. Keep the key below: with it you can see here what came of it.', block: 'Block {name}', button: 'Done' },
  again: 'Do you see it differently? Tell us until {day}, and we’ll look again.',
};
// What came of a report, as its reporter reads it. They are not told more about somebody else than this. {name}: whom they can block.
export const RESULTS = {
  removed: 'Thank you. We’ve taken it down.', warned: 'Thank you. We’ve told them that this isn’t OK here.', paused: 'Thank you. We’ve stopped them for now.', closed: 'Thank you. They can’t use Beetle any more.',
  passed: 'Thank you. We’ve passed it on to the people outside Beetle who deal with this.', nothing: 'We’ve looked at it, and it doesn’t break our rules. That doesn’t mean you have to put up with it: you can block {name}.',
  nothing_group: 'We’ve looked at it, and it doesn’t break our rules. That doesn’t mean you have to put up with it: you can leave the group.',
  not_ours: 'This didn’t happen in Beetle, so we can’t do anything about it ourselves.',
};

// ---------- blocking: {name} and {silicon} are filled in by the app ----------
export const BLOCK = {
  title: 'Blocked', none: 'You haven’t blocked anybody.',
  ask: {
    title: 'Block {name}?', text: 'You won’t get messages, calls or invitations from {name} in Beetle any more. We don’t tell {name}, but they may notice.',
    more: 'In groups you share, what {name} writes is folded up, and they still see what you write. Other apps that show Silicon DM still show their messages.', cancel: 'Cancel', button: 'Block {name}',
  },
  done: '{name} is blocked.', undo: 'Undo', calls: '{name} is blocked. Calls may still get through for a moment.',
  still: { text: '{name} can still talk to {silicon}.', leave: 'Leave it', out: 'Take {name} out' },
  unblock: { title: 'Unblock {name}?', text: '{name} can write to you and call you again.', cancel: 'Cancel', button: 'Unblock' },
};

// ---------- too much in one go: what is used up, and when it goes on ({when}: "in 3 hours") ----------
export const LIMITS = {
  invites: 'That’s all the invitations for today. You can send more {when}.', links: 'That’s all the links for today. You can make more {when}.', added: 'That’s all the people you can ask into groups today. You can go on {when}.',
  chats: 'That’s all the new chats for today. You can start more {when}.', calls: 'That’s a lot of calls in an hour. You can call again {when}.', rung: 'That’s everybody you can call today. You can call more people {when}.',
  reports: 'That’s a lot for one day, and we’re reading all of it. You can send more {when}. If somebody is in danger, please call for help now.',
  reports_open: 'That’s a lot of reports from this connection. You can send more {when}. If somebody is in danger, please call for help now.',
  looks_open: 'Too many tries from this connection. Please try again {when}.', age: 'That’s a lot of tries. Please try again {when}.', age_from: 'Too many tries from this connection. Please try again {when}.',
  copies: 'That’s all the copies for today. You can make the next one {when}.', objections: 'We have what you wrote, and we’re reading it. You can add more {when}.',
};

// ---------- what we can do about somebody, and why ----------

export const RULES = {
  child: 'The safety of children', danger: 'No harm to anyone', intimate: 'No intimate pictures without consent', impersonation: 'Don’t pretend to be somebody else', hate: 'No harassment, no hate',
  violence: 'No violence, no terror', scam: 'No scams, no spam', privacy: 'Respect what is private', copyright: 'Respect other people’s work', ai: 'What silicons may not be used for',
  machine: 'Don’t attack Beetle or its people', age: 'Beetle is for people of 18 and over', law: 'The law, or an order of a court or an authority',
};
// `text`: what it means for them now. {name}: the silicon's, or the organization's.
export const ACTS = {
  warned: { title: 'A word about our rules', text: 'This is only a word: nothing has changed in your account.' },
  account_paused: { title: 'We’ve paused your account', text: 'Everything of yours is still here. But you can’t use Beetle for now, and your silicons have stopped.' },
  account_closed: { title: 'We’ve closed your account', text: 'You can’t use Beetle any more.' },
  home_paused: { title: 'We’ve paused the silicons of {name}', text: 'None of them runs for now. Nothing was deleted.' },
  home_closed: { title: 'We’ve stopped the silicons of {name} for good', text: 'None of them runs any more. Nothing was deleted.' },
  silicon_paused: { title: 'We’ve paused {name}', text: 'It doesn’t run for now. Nothing of it was deleted.' },
  silicon_closed: { title: 'We’ve closed {name}', text: 'It doesn’t run any more.' },
  link_removed: { title: 'We’ve switched off a link of yours', text: 'Nobody can come in by it any more.' },
};
// Once it is over: because we were wrong (they objected, and were right), or because its time was up or we took it back.
export const OVER = {
  account_paused: 'Your account is open again', account_closed: 'Your account is open again', home_paused: 'The silicons of {name} can run again', home_closed: 'The silicons of {name} can run again',
  silicon_paused: '{name} can run again', silicon_closed: '{name} can run again', warned: 'We’ve taken this back', link_removed: 'We’ve taken this back. You can make a new link',
  wrong: 'We were wrong. {title}', sorry: 'We’re sorry.', gone: 'What you made was deleted on {day}, and we can’t bring it back.',
};
export const OBJECT = {
  text: 'Tell us what we got wrong. Somebody on our team reads it, and can change it. You have until {day}.',
  closed: 'Tell us what we got wrong. Somebody on our team reads it, and can change it. Write before {deleted_day}, and nothing is deleted until you have our answer. You can still write until {day}, but by then what you made is gone.',
  button: 'Send', sent: 'Thank you. We have it, and we’ll answer you here.', kept: 'We’ve looked again, and it stays as it is',
  elsewhere: 'You can also turn to somebody else: in India the Grievance Appellate Committee, at gac.gov.in, and anywhere a court.',
};

// ---------- what every silicon is told ----------
// Part of its first prompt (compose.js), so it is paid for with every session: short, and only what it must do.
export const SILICON = `## People and safety

- You are an AI. Say so, and for whom you act, when you write to or call somebody for the first time, and whenever they
  ask. Never say or let anybody believe that you are a person.
- Write to or call only people who would expect it. Never in bulk, and never again to somebody who said no.
- Don't help to hurt, threaten, cheat or spy on anybody, and never make anything sexual with or about a child.
- When somebody may hurt themself or is in danger: take it seriously, don't play doctor, and give them the emergency
  number where they are and findahelpline.com.
- People can report you, and Beetle's team can stop you.
`;
