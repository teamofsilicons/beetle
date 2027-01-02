// Everything that is said about celebrations, in one place (the birthday's lines are from docs/sensitive-words.md, 3). What is
// said on a day itself is in celebrations-days.js. {date} is put in by the app, as the person's language writes a day and a
// month: "4 March", never with a year. What is in [ ] is a link, to `url`.
export const TITLE = 'Celebrations';
export const CHOICES = [
  { id: 'here', title: 'Where I am', text: 'New Year, and the festivals and national days of the country your device’s time zone is in.' },
  { id: 'all', title: 'All of them', text: 'Festivals from everywhere, and the national days of where you are.' },
  { id: 'off', title: 'Off', text: 'Beetle looks the same every day.' },
];

const change = { text: 'Is the day wrong? Change it in your [Silicon Account], and it changes here too.' };
const add = { text: 'Tell us the day and the month, if you like. We don’t need the year.', button: 'Add it', day: 'Day', month: 'Month', save: 'Save' };
export const BIRTHDAY = {
  title: 'Celebrate my birthday', change, add,
  text: 'On {date} Beetle looks a little festive for you, and your own silicons know that it’s your day. We don’t show it to anybody else.',
  leap: 'On 29 February, and on the 28th in other years, Beetle looks a little festive for you, and your own silicons know that it’s your day. We don’t show it to anybody else.',
};
export const BIRTHDAY_AT_WORK = {
  ...BIRTHDAY,
  text: 'On {date} Beetle looks a little festive for you. We don’t show it to anybody else, and {organization}’s silicons aren’t told.',
  leap: 'On 29 February, and on the 28th in other years, Beetle looks a little festive for you. We don’t show it to anybody else, and {organization}’s silicons aren’t told.',
};
export const SAID = { on: 'OK, we’ll celebrate on {date}.', off: 'OK, no celebration. We’ve deleted the day.' };

export const WORDS = {
  birthday: 'Happy birthday',
  press: 'Blow out the candles',
  // What somebody's own silicons hear that day, once. Each tells it in its own words, and nobody gets five messages at breakfast.
  silicon: 'This is from Beetle itself, not from a person: nobody waits for an answer. Today is {name}’s birthday. When you next talk with them today, wish them a happy birthday in your own words. Don’t write to them only because of this. Don’t write the day down: Beetle tells you again when it comes. It’s for them alone. Don’t mention it to anybody else.',
  siliconLog: 'It was told whose birthday it is today.',
};
