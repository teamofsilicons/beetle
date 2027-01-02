// What people read in the steps of trust.js, reports.js and trust-acts.js. Every page and app shows these words and none of
// its own, so what somebody agreed to is known from the version alone. A text with links names them: [terms] is `links.terms`.

// Changed in what somebody says yes to: raise the number, and everybody is asked that tick again.
export const AI = 1;

export const AGE = {
  title: 'When were you born?',
  text: 'We ask everybody this once, and we don’t keep the date.',
  fields: { day: 'Day', month: 'Month', year: 'Year' },
  button: 'Next',
  confirm: { title: 'Is this right?', yes: 'Yes', no: 'Change it' },      // shown to everybody, with the date they gave
  wrong: 'Please check the date.',
};
export const AWAY = {
  title: 'Beetle isn’t for you yet',
  text: 'It is made for people of 18 and over, and we’d be glad to see you then. We didn’t keep your date.',
  slip: 'Was it a slip? Write to [privacy], and give us your id: {id}.',
  things: 'What you have here is deleted on {day}. Until then you can get a copy.',      // only for somebody who has something here
  button: 'OK', copy: 'Get a copy', out: 'Sign out',
};
export const TERMS = {
  first: { title: 'Before you begin', text: 'Your part and ours, in plain words.' },
  again: { title: 'Our terms have changed', text: 'This is what is different:' },
  since: { title: 'Beetle has terms now', text: 'You were here before we wrote them down. Your part and ours, in plain words.' },
  ticks: [
    { id: 'terms', text: 'I agree to Beetle’s [terms] and its [rules].' },
    { id: 'ai', text: 'What I send to a silicon goes to the AI company it thinks with, such as Anthropic, OpenAI or Google. That is fine with me.' },
  ],
  more: 'What we keep about you, why and for how long is in our [privacy] page.',
  button: 'Go on',
  data: 'Get a copy or delete my account',                                // opens Your data, for somebody who doesn’t want this
  out: 'Sign out',
  links: { terms: '/terms', rules: '/rules', privacy: '/privacy' },
};
export const COMING = { title: { terms: 'Our terms change on {day}', rules: 'Our rules change on {day}', privacy: 'Our privacy page changes on {day}' }, button: 'OK', read: 'Read it' };
export const REMIND = {
  title: 'A short reminder',
  text: 'Beetle has [rules], and [terms]. Whoever breaks them can lose what they shared here, or their account. You can report anything that isn’t right.',
  button: 'OK', links: { rules: '/rules', terms: '/terms' },
};
export const LEAVING = { title: 'Your account is being deleted', text: 'Everything of yours here goes on {day}. Until then you can keep it.', keep: 'Keep my account', copy: 'Get a copy', out: 'Sign out' };
export const STOPPED = {
  paused: { title: 'Your account is paused', text: 'Your silicons have stopped, and you can’t use Beetle until this is settled. Nothing was deleted.', until: 'It ends by itself on {day}.' },
  closed: { title: 'Your account is closed', text: 'You can’t use Beetle any more. What you have here is deleted on {day}. Until then you can get a copy.' },
  why: 'Why', object: 'I don’t agree', copy: 'Get a copy', out: 'Sign out',
};

// ---------- a copy, and leaving ----------
export const DATA = {
  title: 'Your data',
  copy: { title: 'A copy of everything', text: 'Your chats, calls, silicons and settings, as a file. It takes a few minutes.', button: 'Make a copy', making: 'Making it. You can go on.', ready: 'Ready until {day}.', get: 'Download', again: 'It didn’t work. Try again.' },
  leave: {
    title: 'Delete my Beetle account', text: 'You have {days} days to change your mind. Then it is gone for good.', confirm: 'Type {id} to confirm.', button: 'Delete my account',
    goes: ['Your silicons, with their memories, prompts, files and logs', 'Your Home and the AI accounts in it', 'Your list of chats, your settings, and what your phones and computers told Beetle', 'What was counted about you'],
    stays: [
      'Messages you sent stay with the people who got them, in Silicon DM. Calls stay in Silicon Ring and files in Silicon Briefcase: you delete those there.',
      'Your Silicon Accounts sign-in stays. You delete it at accounts.teamofsilicons.com/settings, and then it goes everywhere.',
      'Copies of our server go after 7 days. Your id and the day you left stay for 180 days, and a report you made or that is about you for up to a year, because the law or the safety of others asks for it.',
    ],
    silicons: { title: 'Your silicons’ own accounts', keep: 'Keep them, so I can use them elsewhere', delete: 'Delete them too' },
  },
};

// ---------- what can be reported ----------
// `look`, `settle`: hours within which a person of ours looks at it, and decides. They are the shortest any of the rules we
// follow asks for (docs/trust.md, "The clocks"). `top`: before everything else. `safety`: opened with a right of its own only.
export const KINDS = [
  { id: 'child', label: 'A child’s safety', about: 'Sexual content with a child, grooming, or a child in danger', look: 2, settle: 24, top: true, safety: true },
  { id: 'danger', label: 'Somebody is in danger', about: 'A threat to somebody’s life, or somebody who may hurt themself', look: 2, settle: 24, top: true },
  { id: 'intimate', label: 'Intimate pictures without consent', about: 'Real or made with AI, of you or of somebody else', look: 2, settle: 2, top: true },
  { id: 'impersonation', label: 'Pretending to be somebody', about: 'Somebody else’s name, face or voice, or an AI that says it is a person', look: 2, settle: 2 },
  { id: 'hate', label: 'Harassment or hate', about: 'Bullying, threats, stalking, or hate against a group', look: 24, settle: 36 },
  { id: 'violence', label: 'Violence or terror', about: 'Calls for violence, or praise for it', look: 24, settle: 36 },
  { id: 'scam', label: 'Scam or spam', about: 'Tricks for money or passwords, or messages in bulk', look: 24, settle: 168 },
  { id: 'privacy', label: 'Somebody’s private details', about: 'An address, a number, papers or pictures shared without being asked', look: 24, settle: 36 },
  { id: 'copyright', label: 'Copyright', about: 'Your work, used without your permission', look: 24, settle: 168, asks: [
    { id: 'work', label: 'Which work is it, and where can we see it?', long: true }, { id: 'name', label: 'Your full name' }, { id: 'reach', label: 'An email or address where we reach you' },
    { id: 'faith', label: 'I believe in good faith that this use isn’t allowed by the owner, its agent or the law.', tick: true },
    { id: 'right', label: 'What I say here is accurate, and I own the right or act for its owner. I know I can be liable if it isn’t.', tick: true },
  ] },
  { id: 'other', label: 'Something else', about: 'Anything that breaks our rules or the law', look: 24, settle: 168 },
];
export const kindOf = (id) => KINDS.find((k) => k.id === id) || null;
export const HELP = {
  child: 'If a child is in danger right now, call the police: 112 in India and the EU, 999 in the UK, 911 in the US. In India, Childline is 1098.',
  danger: 'If somebody is in danger right now, call for help first: 112 in India and the EU, 999 in the UK, 911 in the US. findahelpline.com lists people to talk to, by country.',
  intimate: 'You don’t need to send us the picture. If you are under 18 in it, takeitdown.ncmec.org can help to stop it elsewhere, and stopncii.org if you are an adult.',
};
export const REPORT = {
  title: 'Report', text: 'A person of our team reads it. Whoever you report isn’t told it was you.',
  sent: { title: 'This is what we get', text: 'Nothing else from your chats.', without: 'Leave the message out' },
  thanks: { title: 'Thank you. We have it.', text: 'Your number is {no}. You’ll hear here what came of it.' },
};
// What came of a report, as its reporter reads it. They are not told more about somebody else than this.
export const RESULTS = {
  removed: 'We removed what you reported.', warned: 'We spoke to them about our rules.', paused: 'We stopped them for now.', closed: 'They can’t use Beetle any more.',
  passed: 'We passed it on to those who have to know.', nothing: 'We looked at it, and it doesn’t break our rules.', not_ours: 'It isn’t in Beetle, so we can’t act on it ourselves.',
};

// ---------- what we can do about somebody, and why ----------

export const RULES = {
  child: 'The safety of children', danger: 'No harm to anyone', intimate: 'No intimate pictures without consent', impersonation: 'Don’t pretend to be somebody else', hate: 'No harassment, no hate',
  violence: 'No violence, no terror', scam: 'No scams, no spam', privacy: 'Respect what is private', copyright: 'Respect other people’s work', ai: 'What silicons may not be used for',
  machine: 'Don’t attack Beetle or its people', age: 'Beetle is for people of 18 and over', law: 'The law, or an order of a court or an authority',
};
export const ACTS = {
  warned: 'A word about our rules', account_paused: 'Your account is paused', account_closed: 'Your account is closed', silicon_paused: '{name} is stopped', silicon_closed: '{name} is closed', link_removed: 'A link of yours no longer works',
};
export const OBJECT = {
  text: 'You can tell us why we are wrong, until {day}. Somebody reads it who can change it.', button: 'Send',
  elsewhere: 'You can also go to a court. In India you can go to the Grievance Appellate Committee, at gac.gov.in.',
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
