# Celebrations

On New Year, festivals, a country's own day and somebody's birthday, Beetle looks a little festive: as if somebody hung up a few
lights, and never like an advert. Somebody in India sees Diwali, somebody in the United States the Fourth of July, and everybody
New Year. Each person can have it where they are, from everywhere, or not at all.

| What | Where |
|---|---|
| The days, their countries and what is said | `server/celebrations-days.js` |
| The dates that move, 2027 to 2037 | `server/celebrations-dates.json`, made by `tools/celebrations/dates.mjs` |
| The pictures | `web/celebrate/`, drawn by `tools/celebrations/draw.mjs` from `tools/celebrations/art/` |
| What is on, for whom, and the choice in Settings | `server/celebrations.js`, words in `celebrations-words.js` |
| Switching it off for everybody | `server/celebrations-admin.js` |
| What the web does with it | `web/celebrate.js`, `web/celebrate-settings.js`, `web/celebrate.css` |
| The tests | `test/celebrations.test.js`, `test/celebrations-work.test.js` |

## Who sees what

- **Where somebody is decides, and nothing else.** The country comes from the time zone of the device they look at, sent with each
  question and never kept. Nobody is asked what they believe, and nothing is guessed, kept or counted about it. A country's
  festivals are for everybody there alike. In a zone that is in no country we know, there is New Year and nothing else.
- **Settings, General, Celebrations**: *Where I am* (the default), *All of them* (festivals from everywhere, and the national day of where
  they are), *Off*. There is no list of festivals to tick: what somebody ticked there would say what they believe.
- **One at a time.** A birthday goes before everything. A day of its own goes before what lasts for days, what is celebrated here before
  what comes from elsewhere, and two that are equal take turns from year to year.
- **It can be closed**, on all devices of that person at once, until that celebration is over.
- What lasts for days has its picture and its opening on the day somebody first sees it. After that only the lights stay.
- Kept for a person: their choice, and of what they closed or saw only the days, never a name. It goes when they leave Beetle, and the
  choice is in the copy of their data.
- Nothing goes to the analytics with the name of a festival, and nothing at all about a birthday.

## Birthdays

The day and the month are where `server/trust.js` keeps them, never the year, and nowhere else. Only the person sees it: it is in no profile,
no chat, no list of an organization, and not in the admin panel. Somebody born on 29 February has it on the 28th in other years. It has a
switch of its own in Settings. Turning it off deletes the day.

Their own silicons hear it that day, once, when their person opens Beetle: they wish them well in their own words when the two next talk,
and don't write only because of it. They are asked not to write the day down, since Beetle tells them again when it comes: so once somebody
turns it off, no silicon congratulates them a year later from its memories. What somebody tells a silicon themself stays as it is. It ends with
"It’s for them alone. Don’t mention it to anybody else." An organization's silicons are never told, because others work with them. Nor is a
silicon that still keeps a session for each chat: it would hear it where nobody talks with it.

## The parts

Flat colours and no gradients, like the rest of Beetle. Drawn for Beetle, by a small program (`tools/celebrations/art/pen.mjs`), so that each can be
changed in its text. Each picture is there as SVG and as PNG at three times its size, and looks good on light and dark.

- **Garland**, 640 × 24: along the top of the list, behind the buttons. Nothing hangs over the beetle, so its antennae have room.
- **Charm**, 40 × 40 around the beetle of 28: a paper hat, a lamp, a flower. Only Beetle's own mark wears it, never an organization's logo.
- **Wash**: a soft colour behind the list, one for light and one for dark.
- **Picture**, 320 × 180, with the greeting: in *the place*, see below.
- **Opening**, once a day on a device: the garland comes down, the charm pops on, a few small shapes move once, and where the picture isn't on
  screen the greeting stands for five seconds in the place of Beetle's name.

What holds for all of it: it covers, delays and moves nothing that somebody works with. It is never over a chat or a call. It stands still after the
opening, so scrolling costs nothing. With reduced motion there is no movement. No flag, no god, no holy script, and nobody's holy signs
as an ornament, apart from the candlestick of Hanukkah, which is what the festival is about.

## The place on the first screen

The page that shows while no chat is open, which Beetle opens with, and on a narrow screen the top of the list, has one place for what is on.
Most days it is empty. `GET /api/today` answers a **list**, so that other kinds of things can use it later; an app shows the first whose kind it
knows, and nothing for one it doesn't. Today there are `celebration` and `birthday`.

It comes and goes by itself while Beetle is open: at midnight where the person is, and as soon as it is switched off. On the page the buttons
below it don't move, and nothing jumps in late: the first answer of a day is waited for up to 0.7 seconds with the room kept free, and the next
opening of that day has it at once. In the list, room is made or taken away only before the list is drawn or while it is out of sight.

## The contract

`GET /api/today?zone=Asia/Kolkata` (the time zone of the device):

```json
{
  "day": "2027-10-29", "again_in": 43180,
  "look": {
    "pictures": { "garland": { "svg": "/celebrate/…", "png": "/celebrate/…", "width": 640, "height": 24 }, "charm": { "…": "…" } },
    "wash": { "light": "#fdf8ef", "dark": "#211b14" }, "title": "Happy Diwali",
    "opening": { "words": "Happy Diwali", "moves": "rise", "shapes": ["glow", "dot"], "colours": ["#f4b43a"] }
  },
  "place": [{ "kind": "celebration", "id": "celebration-2027-10-29-2027-10-29", "title": "Happy Diwali, Dev", "picture": { "…": "…" }, "alt": "…", "press": null }]
}
```

- Most days `look` is null and `place` is empty. `again_in`: seconds until the day ends there, then ask again. The feed says `{ "type": "today" }` when
  something changed. Ask only while somebody looks: the day it is first asked counts as seen.
- `moves`: `fall`, `rise`, `burst`. `shapes`: `paper`, `streamer`, `dot`, `spark`, `glow`, `petal`, `leaf`, `flake`, `heart`. What an app doesn't know it leaves out.
- `press` (a birthday): `{ picture, alt, label }`, the picture after a press: the candles are out.
- The `id` is made of days, so that nothing can be counted with a festival's name.

`POST /api/today/close?zone=…` `{ id }` answers the same, without it. `GET /api/celebrations` and `PUT` (`{ show }`, `{ birthday }` or `{ day: "MM-DD" }`) are the
choice in Settings with all its words; `{date}` in them is for the app, which writes a day and a month as the person's language does.

## Switching it off for everybody

In the admin panel, for owners and admins: one celebration, one country, or everything, until it is over by itself or until somebody switches it on
again. What comes twice within weeks, like Christmas in December and in January, is switched off for the days that are meant. Birthdays have one switch for
all, and the panel shows nobody's. It is kept in `data/celebrations/off.json`, so it stays off after a restart.
Every open page and app hears of it at once over the live feed; one whose feed was away asks as soon as it is back. So it is gone within a minute wherever
Beetle is open. `celebrations-admin.js` says what each function takes and answers.

## The dates

- **Worked out, not asked for.** `tools/celebrations/dates.mjs` works out each date that moves from the sun and the moon (`sky.mjs`) and the rules of its
  calendar, and writes the table. Beetle reads only the table and asks nobody while it runs.
- **Checked** in January 2027 against what is published, for 2027 to 2029 and further where there was something to check: Hong Kong Observatory, Singapore's
  Ministry of Manpower, India's Department of Personnel and Training, Turkey's Diyanet, Korea's public holidays, Drik Panchang, timeanddate.com. They are
  in the test. Where a government published another day than the one worked out, its day is taken (`PUBLISHED` in `dates.mjs`: Holi 2027).
- **Later years are worked out only.** Look at the next year's list each autumn. Worth a look: Holi 2036, and Vesak in Thailand, Laos, Cambodia, Myanmar and Sri Lanka
  in 2031, 2034 and 2037, where an extra month may be counted differently.
- **Where the moon is looked for**, a country decides the evening before. Of the likely days the later one is taken, and it shows for two days: the feasts last three
  days or more, so a day late is still the feast, and a day early would be the last day of the fast. Turkey and Azerbaijan have a calendar made years ahead, and theirs is taken.
- **The table ends with 2037**, and from 1 January 2037 a test fails, a year before it runs out. Then: raise `TO` in `dates.mjs`, run it, and check the next three years.

## What is celebrated

New Year, 1 to 7 January, everywhere. And:

| | Where |
|---|---|
| Christmas | 24 and 25 December in most of Europe, Africa, the Americas, the Pacific and some of Asia; 7 January in BY, EG, ER, ET, GE, ME, MK, RS, RU; 6 January in AM |
| Easter | the same countries without BD, IQ, JO, JP, KR, MY, PS, SY, VN; by the older calendar where the churches have it |
| Carnival | BR, AR, AW, BO, CW, EC, PA, PT, TT, UY |
| Eid al-Fitr, Eid al-Adha | 94 countries where many celebrate it; as Bayram in TR and AZ |
| Diwali | IN, AE, AU, CA, FJ, GB, KE, NZ, US, ZA; Divali in GY, MU, SR, TT; Tihar in NP; Deepavali in LK, MY, SG |
| Holi | IN, FJ, MU, NP; Phagwah in GY, SR, TT |
| Sankranti and Pongal, Raksha Bandhan, Ganesh Chaturthi, Guru Nanak Jayanti | IN |
| Dussehra | IN; Dashain in NP |
| Vesak | LK, BT, KH, LA, MM, TH, SG, MY, ID, IN, NP, HK, KR, MO, TW, each by its own calendar and name |
| Lunar New Year | CN, HK, MO, MY, SG, TW, and for a day AU, CA, FR, GB, ID, MU, NZ, PH, SR, TH, US; Tết in VN; Seollal in KR |
| Mid-Autumn | CN, HK, MO, MY, SG, TW, VN; Chuseok in KR |
| Children's Day | JP |
| Nowruz | IR, AF, TM, TJ, UZ, KG, KZ, AZ |
| New Year in April | TH, LA, KH, MM; Pohela Boishakh in BD |
| Enkutatash | ET |
| Hanukkah | IL, AR, CA, FR, GB, US, on its first free day |
| Rosh Hashanah | IL |
| Midsummer | SE, FI, AX, EE, LT, LV |
| Halloween | CA, GB, IE, US |
| Thanksgiving | US, CA |
| A country's own day | 151 days in 150 countries, each there only |

## What was left out, and why

- **Fasts, mourning and remembrance**: Ramadan, Ashura, Good Friday, Yom Kippur, Maha Shivaratri, Karwa Chauth, Anzac Day, the days of the dead. Beetle has nothing glad to hang up there.
- **Days whose date or name people quarrel about**: Mawlid, Janmashtami and Ram Navami; Columbus Day; the national days of Australia (26 January), New Zealand (Waitangi Day), Spain
  (12 October), Israel, Palestine, Taiwan, Hong Kong, Russia, Ukraine, Belarus, Iran, Afghanistan, Syria and others; Nowruz in Turkey and Iraq; Christmas where it may not be shown in public.
- **National days that are about a war, a coup or the dead**, countries with two rival days, and countries with none (the United Kingdom).
- **Festivals of a part of a country**: the time zone says India, and not Kerala. So no Onam, Vishu, Baisakhi, Bihu, Puthandu, Ugadi or Gudi Padwa, and no Saint Andrew's Day in Scotland.
- **What can't be drawn without somebody's holy signs**: Mahavir Jayanti.
- **Days made for selling**: Valentine's Day, Black Friday, Mother's and Father's Day, which also hurt some people.

To add a day: a line in `celebrations-days.js`, its date if it moves (`dates.mjs`), its look in `art/`, then `node tools/celebrations/draw.mjs`. The tests say what is missing.

## Trying it

In dev mode and beside the stand-ins (`BEETLE_PORT=4980 npm run dev:orgs`): `GET /api/dev/today?day=2027-10-29&in=IN&to=/` makes it that day and that country for everybody on this Beetle,
with `&at=23:59:30` to watch the day end, and without a day it is today again. Or from the start: `BEETLE_DAY=2027-10-29 BEETLE_COUNTRY=IN`. A birthday:
`POST /api/dev/trust {"to":"birthday","day":"10-29"}`.
