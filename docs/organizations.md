# Organizations in Beetle

The plan for organizations, and the contract every app builds against. Written 2 January 2027, and kept in step with the server as it is built.
Names in the examples are made up: the organization `acme`, its people `c:alex.acme` and `c:bea.acme`, its silicon `si:pebble.acme`.

1. [In short](#1-in-short)
2. [Words](#2-words)
3. [Who may do what](#3-who-may-do-what)
4. [Screens and paths](#4-screens-and-paths)
5. [In this release, later, and no](#5-in-this-release-later-and-no)
6. [How it is built](#6-how-it-is-built)
7. [Data](#7-data)
8. [Several accounts on one device](#8-several-accounts-on-one-device)
9. [The API](#9-the-api)
10. [How fast things take effect](#10-how-fast-things-take-effect)
11. [What silicons of one Home share](#11-what-silicons-of-one-home-share)
12. [Needed from outside Beetle](#12-needed-from-outside-beetle)
13. [Who builds what](#13-who-builds-what)
14. [Risks and tests](#14-risks-and-tests)
15. [Decided, and to be checked](#15-decided-and-to-be-checked)

## 1. In short

- A person can be in Beetle as an **individual** and as a member of any number of **organizations**. Each is an account of its own, with its
  own chats, contacts, files and calls. They are never merged.
- **Silicon Organizations is the truth** about who is in an organization, their role and their teams. Beetle keeps a short copy, for about a
  minute, and asks again before anything that matters.
- An organization has **one Home**. It, its model accounts and its silicons belong to the organization, and stay when people leave.
- Beetle itself keeps only: the organization's Home, who may use which silicon, who may see the Home and its usage, join links, a record of
  activity without words, and each person's notification settings.
- Several accounts can be signed in on one device at once. All of them receive messages and calls. Switching signs nothing out.
- Everybody who uses Beetle today has an individual account and notices nothing, except a new line in the account menu.

## 2. Words

| In Beetle | Means |
| --- | --- |
| Individual | A person's own account, `c:alex`, with a Home of their own |
| Organization | `acme`. Its members are `c:alex.acme`, its silicons `si:pebble.acme` |
| Work account | A person's account in an organization. In the app we say "your Acme account" |
| Team | What Silicon Organizations calls a team. Never "group": a group is a group chat |
| Owner, Admin, Team admin, Member | As at Silicon Organizations |
| Guest | Somebody outside the organization who was let in to one silicon |
| Organization id | `acme`. It never changes. A name ("Acme Inc.") can |
| Handle | The part before the dot: `alex` in `c:alex.acme` |

## 3. Who may do what

Two kinds of answers: what comes from Silicon Organizations (role, teams) and what Beetle adds (rights to the Home, use of a silicon).

### Rights an owner or admin can give

To single people or to teams, in Settings → Home and usage.

| Right | What it opens |
| --- | --- |
| `home` See the Home | Its model accounts by name, its silicons and its models. No limits or usage |
| `usage` See usage | Limits, and how much is used |
| `configure` Change the Home | Connect and remove model accounts, choose models. Includes the two above |
| `make` Make silicons | Make silicons, and manage those one made |

### Who may use a silicon

Each silicon has one answer to "Who can use it": **as the organization decides**, **everyone**, or **chosen** teams and people. The
organization decides "everyone" (from the start) or "only who I choose". Owners and admins can always use every silicon. So can its maker, as
long as they have the right `make`.

"Chosen" is one picker for teams and people together. So "this team, and also Bea" is two entries, and a person's extras can also be set from
their own page. Beetle's list alone decides. Putting a silicon in a team at Silicon Organizations changes nothing in Beetle.

"Manages it" below means: owners, admins, and whoever made the silicon while they have the right `make`.

| Action | Owner | Admin | Team admin | Member | Guest |
| --- | --- | --- | --- | --- | --- |
| **Silicons** | | | | | |
| Chat with a silicon, call it, open what it made of the chat | all | all | where let in | where let in | the one |
| Add a silicon to a group chat | all | all | where let in | where let in | no |
| See a silicon's settings, prompts, files and work log | all | all | if they manage it | if they manage it | no |
| Change, start, stop, restart a silicon | all | all | if they manage it | if they manage it | no |
| Choose who can use it | all | all | if they manage it | if they manage it | no |
| Make a silicon | yes | yes | into their teams | with `make` | no |
| Ask for a silicon | – | – | yes | yes | no |
| Answer such a request | yes | yes | no | no | no |
| Bring one to Beetle that the organization already has | yes | yes | no | no | no |
| Remove a silicon | yes | yes | no | no | no |
| **Home** | | | | | |
| See the Home | yes | yes | with `home` | with `home` | no |
| See limits and usage | yes | yes | with `usage` | with `usage` | no |
| Connect and remove model accounts, choose models | yes | yes | with `configure` | with `configure` | no |
| Give or take back these rights | yes | yes | no | no | no |
| **People** | | | | | |
| See members | all | all | their teams, and who runs the organization | their teams, and who runs the organization | no |
| Invite by email or id | yes | yes | into their teams | no | no |
| Make a join link for the organization | yes | yes | into their teams | no | no |
| Let in who asks by a link | yes | yes | into their teams | no | no |
| Rename a member's handle | yes | yes | no | no | no |
| Remove a member | yes; owners by a vote | members; other admins with "manages admins" | no | no | no |
| Make someone admin, or take it back | yes | with "manages admins" | no | no | no |
| Let an admin "manage admins" | yes | no | no | no | no |
| Make, rename and delete teams | yes | yes ¹ | no | no | no |
| Add and remove members of a team | yes | yes ¹ | their teams | no | no |
| Make someone team admin | yes | yes ¹ | in their teams | no | no |
| Let a guest in to a silicon | yes | yes | see below | see below | no |
| Take a guest out | yes | yes | if they manage it or let them in | the same | themself |
| **Organization** | | | | | |
| Change name and photo | yes | yes | no | no | no |
| Change Beetle's settings for it | yes | yes | no | no | no |
| See activity | all | all | their teams' members | their own | no |
| See the organization's log | all | all | their teams' members | their own, without who did it | no |
| Sign a member out of Beetle | yes | members; admins with "manages admins"; never owners | no | themself | no |
| Offer ownership, step down, vote an owner out | yes | no | no | no | no |
| Leave | not the last owner | yes | yes | yes | themself |

¹ As long as the owners leave "Admins can manage teams" on at Silicon Organizations. It is on from the start, and owners can change it in Teams.

A team can be an *admin team* there: everyone in it is an admin. Beetle shows them as Admin, "by the team Ops".

**Letting guests in** is a setting of the organization: *owners and admins* (from the start), *whoever manages the silicon*, or *everyone who can
use the silicon*.

**Making silicons without being an admin.** Silicon Organizations lets only admins and team admins make a silicon. When somebody else has the
right `make`, Beetle makes it with the sign-in of the admin who gave them the right. The page for giving it says so: "At Silicon Organizations
it'll say that you made them. Beetle notes who asked." If that admin is signed out of Beetle or isn't an admin any more, making one
becomes a request to the owners and admins, and the person is told.

**What a guest gets** is exactly what somebody invited to an individual's silicon gets today: they chat and call from their own account, and the
silicon can write to them. They see nothing of the organization but its name and the silicon.

**Messages to a silicon.** An organization's silicon takes private messages and calls from:

1. people who may use it, and its guests,
2. silicons of the same organization,
3. somebody outside whom it wrote to first, for 14 days after its last message to them.

Anyone else gets one answer a day: "Hi, I'm Pebble. I can only talk with people Acme has let in. Whoever gave you my name can help with that." "Anyone can write to it" in
the silicon's settings opens it to all. In a group chat everyone in the group can talk to it, and the page for adding it says so. Silicons of individuals stay as they are.

**Devices.** An organization's silicon asks for every part of a person's phone or computer. Nothing is open by itself, as it is for
one's own silicons ([device-choices.md](device-choices.md)). Nobody else, admins included, can open a part for them. It can ask only people who
may use it. Who can't use it any more keeps what they chose for it, and it holds again if they get the silicon back.

## 4. Screens and paths

On a computer (Web wide, Mac, Windows) settings are two panes: sections at the left, the page at the right. On a phone each section is a page of
its own with a back button, and pickers and menus are sheets from below. iPad and narrow windows follow the width. Below, **C** is a computer and **P** a phone; where neither is named they are the same.

### States every screen shares

| State | What shows |
| --- | --- |
| Loading | The page's frame at once, with grey lines where the rows come. What is known from last time shows right away, and is then replaced |
| Empty | One sentence that says what would be here, and the button that makes the first one |
| Error | "That didn't work." with the server's `message`, its `hint`, and **Try again**. What was typed stays |
| No permission | The page isn't in the list of sections. Opened by its address: "Only owners and admins can see this." and **Back** |
| Organizations isn't answering | A line on top: "You can chat as always. Changes to Acme have to wait: Silicon Organizations isn't answering right now." Rows stay from the last answer, buttons that change something are off |
| Sign in again | For a sign-in from before this release: "To show your organizations, Silicon Accounts asks once more." **Continue** · **Not now**. Shown once; afterwards only where it is needed |
| No longer a member | The account leaves the list. **You're no longer in Acme** "Its chats and silicons are closed to you now. Your individual account is as it was. If you have questions, ask an owner or admin of Acme." **OK** opens the account used before |
| Signed out by an admin | **You've been signed out of Acme** "One of its admins did that. You're still a member, and can sign in again any time." **OK** · **Sign in** |
| Blocked by the organization | **Beetle can't open Acme yet** "Acme hasn't allowed {app}, and Beetle needs it. An owner or admin can turn it on." **Use another account** · **Try again** |
| A silicon was taken away | Its chat closes. **Pebble isn't available to you any more** "Somebody at Acme changed who can use it. If you still need it, ask an owner or admin." **OK** |

### 4.1 First time

**Sign in.** The landing page and **Sign in** stay. Silicon Accounts asks which account. What comes next:

| Who comes back | Where they land |
| --- | --- |
| An individual account that has used Beetle | Where they were, as today |
| An individual account that is new | **Choose** (4.2) |
| A work account | That organization, right away. Nothing is asked. New ones get the "You're in Acme" note (4.7) once |
| Anyone who came by a link | That link's page (4.7, 4.8) |

Nothing is made for a new person: no Home, no folder, no silicon.

### 4.2 Choose `#/start`

Title: "How will you use Beetle?" Two large cards, side by side (C) or one above the other (P). Nothing else but the account at the
foot with **Use another account**.

| Card | Text | Goes to |
| --- | --- | --- |
| **Individual** | "A Home and silicons of your own." | 4.3 |
| **Organization** | "One Home and silicons shared with your team." | 4.4 |

If invitations wait for this account, they are above the cards: "Acme invited you" **Join**. Both can be had later; a line under the cards says "You can add the other at any time."
States: saving (the card's own spinner), error under the cards. Coming back before choosing shows this page again. What Beetle asks of everybody once (age, terms) comes before this page.

### 4.3 Individual

**The first page `#/`.** The chat list is empty. In the middle: "Make your first silicon", one line on what a silicon is, and the button
**Make a silicon**. Under it, small: "or start a chat with someone you know".

**Making the first one `#/new`.** The first time, making a silicon has two steps, and the page shows both ("1 Your Home · 2 Your silicon").

1. **Your Home.** "Your silicons live in your Home and think with the model accounts you connect there." The list of providers that the Home page
   has today, each with **Connect**. **Make my Home** is off until one is connected, with the line "Connect at least one." The Home itself is made when the first **Connect** is pressed. States: making ("Making your Home…"), a provider's sign-in
   under way, signed in, failed with **Try again**.
2. **Your silicon.** Today's page for making a silicon.

The step for the Home never shows again once there is a Home with a connected account. **Home** in the menu opens the same first step while there is none.

### 4.4 Your organizations `#/start/org`

- With invitations or organizations: a list. Each row has photo, name, `alex.acme`, role. A row's button is **Open** (signed in here), **Sign in** (4.10 with this account wanted) or **Join** (an invitation, 4.7). Under the list: **Make a new organization**.
- With none: straight to 4.5, with **Back**.
- Sign in again, where the sign-in is too old to ask.

### 4.5 Make an organization `#/org/new`

Made from an individual account only. Opened from a work account, it says "New organizations are made from your individual account" and **Continue with c:alex** (or adds one, 4.10). Nobody has to have an individual Beetle for it: the sign-in is used only for this.

**Step 1, details.** On one page:

| Field | Rules and what shows while typing |
| --- | --- |
| Photo | Optional. PNG, JPEG or WebP, up to 2 MB. Cropped to a square first. Without one: the first letter on a colour |
| Name | 1 to 100 characters |
| Organization id | Filled in from the name until it is changed by hand. 3 to 30 of `a-z 0-9 _ -`. Asked 400 ms after the last key: "acme is free", "acme is taken" with up to three ideas, or "Couldn't check. Try again". "This can't be changed later." |
| Your handle | Filled in from the personal handle. Same letters. Shows "You'll be **alex.acme**" |

**Next** is on when all is valid.

**Step 2, confirm.** The photo, "Acme", `acme`, "You'll be alex.acme, its owner", and three lines: "It gets a Home and silicons of its own. They belong to Acme, not to you." "Chats in Acme are separate from your own." "The id acme can't be changed." **Make Acme** · **Back**.
States: making ("Making Acme…", safe to reload: the page asks how far it is), taken meanwhile (back to the field), failed.

**Step 3, one tap at Silicon Accounts.** "Acme is ready. Choose **alex.acme** on the next page." **Continue** opens Silicon Accounts (4.10).

**Step 4, invite `#/org/welcome`.** "Who else is in Acme?" The invite form of 4.13 with both parts, by email and by link. **Done** · **Skip for now**. Both go to the first page.

**First page of an organization `#/`.** For who may make silicons: "Make Acme's first silicon" **Make a silicon** (step 1 is then "Acme's Home", for who has `configure`; without it: "Acme's Home isn't ready. Ask an owner or admin."), and **Invite people**. For a member while there are none: "Acme has no silicons for you yet." **Ask for a silicon**, and "Start a chat with someone in Acme".

### 4.6 The account menu

At the foot of the chat list (C: a menu above it; P: the photo in the top corner, as a sheet). From top to bottom:

1. The account in use: photo, name, `c:alex.acme`, and "Acme · Owner" or "Individual".
2. Every other account signed in here: photo, organization or "Individual", how many unread, and a small sign when muted. Press: switches at once.
   A signed-out one says "Sign in again". C: ⌘/Ctrl with Alt and 1 to 9 switch.
3. **Add an account…** (4.9).
4. **Mute this account…** (1 hour, until tomorrow, until I turn it on) or **Unmute**.
5. What the foot has today: Settings, Get the apps, and so on. In an organization also **Acme settings** for everyone; members see fewer sections.
6. **Sign out of this account**. With several: also **Sign out of all**.

The foot shows the sum of unread of the other accounts as a dot on the photo.

### 4.7 Joining an organization

**By link `#/org/join/<token>`.** Before signing in: photo, "Join Acme on Beetle", "Alex invited you", the teams it gives, and **Continue with Silicon Accounts**. Signed in with an individual account:

- "You'll be **bea.acme**", the handle can be changed, its availability shows as in 4.5.
- **What Acme can see**, always open, not behind a button:
  > - **When and how much, not what.** Owners and admins see when you use Beetle here, on what kind of device, which silicons you talk to and how much, and when you're on calls. They don't see your messages.
  > - **With one exception.** A silicon keeps a log of its work, and what you wrote to it can be in there. Whoever looks after that silicon can open the log, and opening it is noted.
  > - **Your individual account stays yours.** Acme sees nothing in it.
- **Not now** · **Join Acme**. Then "Choose **bea.acme** on the next page" and Silicon Accounts once. Then Acme, with the note "You're in Acme. These silicons are for you." and their faces.

| State | Text and buttons |
| --- | --- |
| The link asks first | The button is **Ask to join**, with a note of up to 200 characters. Then: "We've asked Acme's admins. You'll hear here when there's an answer." **Take it back** |
| Not let in | **Acme didn't let you in** "If you think that's a mistake, talk to whoever sent you the link." **OK**. Shown until they press it. Not who said no, nor why |
| Waiting, because the maker isn't signed in anywhere | The same page as above. The person isn't told why |
| Ended, used up, switched off, its maker left | "This link doesn't work any more. Ask whoever sent it for a new one." One text for all four |
| Already a member | "You're in Acme already." **Open Acme** |
| Signed in as a work account | "Links are for your individual account." **Continue with c:bea** or **Use another account** |
| No Silicon Account yet | Silicon Accounts makes one on the way |
| The handle is taken or kept back | On the field |

**By email.** Silicon Organizations sends it, and its page at Silicon Accounts accepts it. In Beetle the invitation shows on **Choose**, in the account menu ("1 invitation") and at `#/org/invite/<id>`, which whoever invites can copy and send themself. That page is the one above with a fixed handle, **Join Acme** and **Decline**. An invitation for another account says "This invitation is for another account." **Use another account**.

### 4.8 Joining as a guest `#/invite/<token>`

Today's page. For an organization's silicon it says "**Pebble**, a silicon of Acme", and "You talk to Pebble from your own account, and you don't become a member of Acme." **What Acme can see** is here too, shorter: "Acme sees when you talk to Pebble and how much, not what. But Pebble keeps a log of its work, and what you write to it can be in there. Whoever looks after Pebble can open that log." Who is new lands in the chat; **Choose** comes only when they press **Make a silicon** or Home. Links that ask first and ended links as in 4.7.

### 4.9 Add an account `#/accounts/add`

A short list: **Your organizations** that aren't signed in here (from the individual account), invitations, **Make a new organization**, **Join with a link** (a field for it), **Individual** when there is none ("Add your individual account"), and **Another Silicon Account**. Everything but joining and making goes to 4.10. At ten accounts: "Ten accounts fit on one device. Sign out of one first."

### 4.10 Through Silicon Accounts

Beetle opens Silicon Accounts' own page "Choose your account". It can't preselect one, so Beetle says before it which to choose. Coming back:

- The wanted one: it opens.
- Another one: it is added and opens, with "You signed in as bea.acme, not alex.acme." **Try again**.
- One that is signed in here already: it opens. Its older sign-in on this device ends.
- Cancelled: back to where they were. Nothing changed.

### 4.11 The invite question

**Share** on an organization's silicon, and **Invite** anywhere else in an organization, ask the same thing first when the person may do both:

> **Who should be let in?**
>
> **Only Pebble.** They talk to Pebble from their own account. They see nothing else of Acme.
>
> **All of Acme.** They become a member, with an Acme account. They get every silicon that is for everyone and can write to everyone they know in Acme.

"Only Pebble" goes to today's share page (by id, email or link), with the link's choices of 4.13. "All of Acme" goes to the invite form. Who may do only one of them goes straight there. Who may do neither: "Ask an owner or admin to let someone in." with their names. People of Acme who can't use Pebble yet are offered first: "Bea is in Acme. Let them use Pebble?"

### 4.12 Organization settings `#/org/<section>`

Sections in this order. Who sees which follows from section 3.

| Section | On it |
| --- | --- |
| **Profile** | Photo, name, id (with copy), made on. Who may: **Change photo**, name saves when leaving the field. Others read |
| **Members** `#/org/members` | Search, filter by role and team. Row: photo, name, `bea.acme`, role, teams, last here (for who may see activity). Press: the person's page. **Invite** on top. Silicons aren't in this list |
| **A member** `#/org/members/<uuid>` | See below |
| **Teams** `#/org/teams` | Row: name, number of people. **New team** (name, what it is for, people). A team's page: name, people with **Add** and **Remove**, **Team admin** on each, silicons it can use with **Change**, its rights to the Home, an "Admins" mark on an admin team, **Delete team** ("3 silicons are only for this team. After this, only owners and admins can use them."). Owners also have "Admins can manage teams" |
| **Invitations and links** `#/org/invites` | 4.13 |
| **Silicons** `#/org/silicons` | "New silicons are for: everyone / only who I choose." Then each silicon: face, name, who can use it in words ("Everyone", "Design and 2 people"), who made it. Press: 4.14. **Bring one to Beetle** lists the organization's silicons that aren't here ("It stops where it runs now, because it gets a new key."). Also requests for silicons that wait |
| **Home and usage** `#/org/home` | Who can see the Home, see usage, change the Home, make silicons: four rows, each with the same picker of teams and people, "Owners and admins always can". **Open the Home**. The note of section 11 |
| **Guests** `#/org/guests` | Who may let guests in (three choices). All guests by silicon, with who let them in and **Take out** |
| **Activity** `#/org/activity` | 4.15 |
| **Security** `#/org/security` | Who is signed in to Beetle: person, kind of device, app, last here, **Sign out**. **Sign everyone out…** (owners; not oneself): "Sign everyone out of Acme? Everybody but you has to sign in again. What they wrote but didn't send may be lost." **Cancel** · **Sign everyone out**. A line on app access: "Which apps people may use is set at Silicon Organizations." **Open** |
| **Ownership** `#/org/owners` | Owners. **Offer ownership** (to a member; they accept in Beetle), **Step down**, **Ask to remove an owner** (the vote, who voted, when it ends): "Ask the owners to remove Bea as an owner? They vote until {day}, and {needed} of {of} have to say yes. Nothing changes before that." **Cancel** · **Ask them**. Bea reads: "Alex asked the owners to end your ownership of Acme. They vote until {day}. Until then nothing changes." **See the vote** |
| **Leave** `#/org/leave` | "Leave Acme? You lose Acme's chats and silicons, and the silicons you made stay with Acme. bea.acme can't come back: if you join again, you get a new id. Your individual account stays as it is." **Stay** · **Leave Acme**. Type the handle to confirm. The last owner: "Acme needs an owner. Hand it on first, then you can leave." **Offer ownership** |

**A member's page.** Photo, name, id, role, joined on.

| Part | Buttons |
| --- | --- |
| Role | Owner, Admin, Member; "Manages admins" for admins |
| Teams | **Change** (picker) |
| Silicons | Every silicon they can use and why: "for everyone", "by the team Design", "let in". **Let them use another…** adds them to a silicon. **Take back** where they are let in themselves. On one that comes by a team or everyone: "Pebble is for everyone. Change who can use it?" goes to 4.14 |
| Rights to the Home | What they have and from where |
| Activity | The last 30 days, and **All** |
| Signed in on | Their devices, **Sign out** on each, **Sign out everywhere**: "Sign Bea out everywhere? Bea stays a member and can sign in again right away. To keep Bea out, remove Bea from Acme." **Cancel** · **Sign Bea out** |
| | **Change handle** ("Their id becomes… People who know the old one have to be told."), **Remove from Acme**: "Remove Bea from Acme? Bea is signed out everywhere and loses Acme's chats and silicons. What Bea made stays. Beetle tells Bea that they're no longer in Acme, but not why, so a word from you helps." **Cancel** · **Remove Bea** |

On a phone the same parts, one below the other.

### 4.13 Invitations and links

**The form.** Two tabs.

- **By email or id.** Lines: email or `c:bea`, handle (filled in from it), team (optional), role (Member; Admin for who may). **Add another**, up to 20. **Send**. Each line then shows *sent*, or its own error and stays. "Silicon Organizations sends the email. You can also copy the link and send it yourself."
- **By link.** What it gives: Acme, and teams. It always gives the role Member, and the page says so. Ends: 1 day, **7 days**, 30 days, or a date up to 90 days. How many people: **any**, or a number. **Ask me first**: off. **Make link**, then the link with **Copy**, **Share** (P) and a QR code.

**The list.** Waiting to be let in (**Let in**, **Say no**), invitations sent (**Send again**, **Copy link**, **Take back**), links: what it gives, who made it, used 3 of 10, ends in 4 days; **Copy**, **Change**, **Renew** (a new address and a new end; the old one stops), **Switch off**. A link whose maker can't invite any more shows as off, with the reason. A link whose maker is signed out of Beetle says "Alex is signed out. People who open it have to be let in by hand."

The links for one silicon have the same choices. They are on the silicon's share page and, for who may see them, in this list.

### 4.14 Who can use a silicon `#/s/pebble.acme/settings/who`

In the silicon's settings, and first when a silicon is made for an organization.

- Three choices: **Like the rest of Acme** ("now: everyone"), **Everyone in Acme**, **Only who I choose**. The third opens the picker: teams first, then people, with search.
- "Owners and admins can always use it." Always there.
- **Who that is now:** the resulting people with the reason, for who sees all members.
- **Guests** with **Invite** and **Take out**.
- **Who can write to it:** the people above (from the start), or anyone.
- The note of section 11.

Changes save at once, with "Saved" and **Undo** for ten seconds. When somebody loses it: "Bea and 3 others can't use Pebble any more."

### 4.15 Activity `#/org/activity`

- On top: days (7, **30**, 90), person, team.
- **People:** last here, days used, messages to silicons, calls and minutes, kind of device. Press: one person, by day and by silicon.
- **What changed:** one list of Beetle's own log and the organization's log from Silicon Organizations, newest first, with who and when. **Download** as CSV.
- At the foot: "This shows when and how much, not what was said. What people did in other apps isn't here."

Before a silicon's work log opens in an organization: "What people wrote to Pebble can be in here. That you opened it is noted in Acme's activity." **Go back** · **Open the log**

Members see the same page for themself alone, under Settings → Privacy: **What Acme's admins see about you** "The same page they see, with only you on it. We keep it for 90 days."

### 4.16 Notifications, for each account

Settings → Notifications has a part for the account in use and a list of the other accounts.

- **Mute:** nothing is shown or sounds, messages are only counted. "Calls still ring" is on.
- **Quiet hours:** days, from, to. Messages show without a sound. "Calls still ring" is off.
- These follow the account to every device. Today's choices for one device stay and are on top of them: the quieter one wins.

With more than one account on the device, a notification says which it is for: the organization's name as a second line. A press opens it in that account. With one account nothing changes.

**Calls.** A ring says "Pebble · Acme". **Answer** switches to that account and answers. When a call is on already, it is shown as a second call is today. During a call, switching keeps the call in the apps; on the web the other account opens in a new tab.

### 4.17 Everywhere else

- The top of the chat list says the organization's name while in one.
- New chat and @ suggest the organization's people and silicons first.
- Making a silicon shows `.acme` after the handle, and "It belongs to Acme."
- Individual Settings don't change. In an organization they hold only what is the person's own: notifications, devices, appearance, privacy.
- Lock screen, widgets and share sheet: the account is shown, and can be chosen where something is sent.

## 5. In this release, later, and no

**In this release**

| What | Why |
| --- | --- |
| Choosing, making an individual Home, making an organization | The way in |
| Several accounts, switching, adding, notifications from all | Asked for |
| Organization settings: profile, members, teams, invitations, links, silicons, Home and usage, guests, activity, security, ownership, leaving | What running an organization takes |
| Who can use a silicon, rights to the Home | Asked for |
| Guests, and links for one silicon | Asked for |
| Asking for a silicon | Otherwise a member without the right is stuck |
| Bringing a silicon the organization already has | Otherwise it can't be used here at all |
| Mute and quiet hours for each account | Asked for |
| A page with what admins see about oneself | People should be able to check it |

**Later**

| What | Why not now |
| --- | --- |
| Moving or copying an individual's silicon to an organization | The id and the custodian change, so it is a new silicon. Copying needs care with its memory |
| Limits on usage for a person, team or silicon | Needs usage by person, which the models' accounts don't tell |
| Notices by email to admins | The log is there first |
| App access, publishing rights and admin teams inside Beetle | Silicon Organizations has pages for them. Beetle links there |
| Silicons as admins of an organization | Not asked for, and risky |
| Taking a whole organization off Beetle with one button | Rare and can't be undone. Silicons and model accounts can be removed one by one |
| A work log that shows "message from Bea, 240 characters", and the words only to somebody who may read that chat | Today the log is one text that the silicon's runtime writes. It has to say first which lines are somebody's words |
| Paying | Beetle has no payments |
| Analytics events, a panel for Beetle's team | Planned elsewhere. `server/org-activity.js` and `server/may.js` are the places to hook in |

**No**

| What | Why |
| --- | --- |
| Reading members' chats as an admin | Said on the joining page; it would break trust |
| Merging a person's individual and work chats | They are two accounts to everyone else |
| A member list of Beetle's own | Two truths drift apart |
| Join links that make admins | A link can be passed on |
| Changing an organization's id | Silicon Organizations doesn't |
| Roles one can define oneself | Four rights and teams cover what was asked |
| Walls between the silicons of one Home, or several Homes for one organization | Decided: they share one Home and one file system (section 11) |

## 6. How it is built

### One place that answers

`server/may.js`. Nothing else compares owners.

```js
keyOf(session)              // the Home this account works in: 'c:alex' or 'org:acme'
may(session, right, spec?)  // true or false, from the short copy. No waiting
need(session, right, spec?) // the same, or throws 403 no_right; loads and returns the spec when given a handle
fresh(session)              // asks Organizations again if the copy is older than 10 s; before every change
audience(spec)              // the account ids signed in here that may use it, guests included: for feed, rail, push
why(account, spec)          // 'owner' | 'admin' | 'maker' | 'everyone' | 'team:<id>' | 'person' | 'guest' | null
```

Rights with a silicon: `use, manage, log, who, guests, remove`. Without: `home, usage, configure, make, ask, invite, members, teams, settings, activity, security, owners`.

For an individual `may` says what the code does today: everything for the custodian, `use` for a guest. A session whose id has no dot never reaches organization code.

### Names

| What | Individual | Organization |
| --- | --- | --- |
| Owner in a silicon's record, `spec.owner` | `c:alex` | `org:acme` |
| Home's folder and record | `c_alex` | `o_acme` |
| Linux user's stem | `bh-c-alex` | `bh-org-acme` |
| Silicon's handle everywhere in Beetle | `pebble` | `pebble.acme` |
| Its folder, file, unit | `pebble/pebble.silicon`, `beetle-si-<uid>-pebble.service` | `pebble.acme/pebble.acme.silicon`, `beetle-si-<uid>-pebble.acme.service` |
| Its address and photo | `#/s/pebble`, `/pfp/pebble-….png` | `#/s/pebble.acme`, `/pfp/pebble.acme-….png` |

`org:` isn't the id of any account. A place that was missed and still compares `spec.owner` with an account therefore says no, never yes. Two organizations may both have a `pebble`, and so may an individual.

A handle in Beetle is its own handle as today, then optionally a dot and an organization id of 3 to 30 `[a-z0-9_-]`. One pattern, `FULL_HANDLE` in `records.js`, used by `silicons.js` (and `homeOf`), `logbook.js`, `accounts.js` (`idAvailable`), `index.js` (`/pfp/`, `ownName`: the dot is escaped there), `deploy/import-logs.js` and `deploy/beetle-home` (`HANDLE_RE`, `TRASH_RE`, `UNIT_RE`). In the `.silicon` file the id is written in quotes: `id = "si:pebble.acme"`. The interpreter's check takes it.

Files for one person (`phones/`, `rail/`, `mutes/`, `attention/` …) are named by their id today. A handle in an organization can change, and later go to somebody else. `data/people.json` keeps which file belongs to which uuid: after a rename the person keeps their things, and a new holder of the name starts empty.

### Callers that change

Every one that compares `spec.owner` or `guests`, or takes `session.account.id` for the Home:

| File | What changes |
| --- | --- |
| `silicons.js` | `owned`, `reachable`, `mine`, `shared`, `roleOf`, `isGuest` ask `may.js`; `view` adds `can`, `org`, `maker`; making, adopting, login |
| `index.js` | All of `/api/home…` with `may.keyOf` and a right; making, adopting, changing, deploying, acting, removing, files; `/api/me` |
| `making.js`, `minds.js`, `default-dna.js`, `catalog.js`, `home-chat.js` | The Home's key in place of the owner |
| `supervisor.js`, `sandbox.js`, `home.js`, `omni.js`, `live.js`, `updates.js` | The Home's key in place of the owner; who hears of a state: `audience(spec)` |
| `chats.js`, `routes-chat.js`, `routes-calls.js`, `interface-routes.js`, `interface-shot.js`, `interface-whose.js`, `logbook.js` | `need(session, 'use' \| 'manage' \| 'log', handle)` |
| `compose.js` | What a silicon is told: "You belong to Acme. These people look after you" in place of "your custodian"; phone off until asked |
| `blocked.js` | Who is told to fix it: those with `configure`. Others read "Acme's admins were told" |
| `rail.js`, `feed.js`, `groups.js`, `finding.js`, `explored.js` | The list of silicons for an account; `audience` |
| `phone.js`, `computer.js` | No part open by itself for an organization's silicon; `use` in place of custodian or guest |
| `silicon-requests.js` | For an organization, requests go to owners and admins; people can ask too |
| `social.js` | Sharing: who may, links with an end, organization lines |
| `carbons.js`, `records.js`, `accounts.js`, `auth.js`, `attention.js`, `mutes.js`, `push.js` | Names, several accounts, notification settings |

A test reads the sources and fails when `spec.owner ===`, `.owner !==` or `.guests` shows up outside `may.js`, `silicons.js` and `records.js`.

### New files on the server

`may.js` · `orgs.js` (Silicon Organizations: calls, short copy) · `org-listen.js` (its stream of changes) · `org-taken.js` (what ends with a right) · `org-settings.js` · `org-links.js` · `org-activity.js` · `org-forget.js` (nothing of somebody under 18 stays) · `org-news.js` and `org-pushes.js` (who is told) · `people.js` (uuid to file, who chose what) · `renames.js` · `device-accounts.js` · `notify.js` · `routes-orgs.js`. In the runner: `door.py`.

### Asking Silicon Organizations

- With the token for `silicon-organizations` in the person's sign-in. A sign-in from before has none; then role and teams are read through Organizations' integration addresses with the DM token, which is enough for chatting. Changing something there asks the person to sign in again, once.
- The copy for an account is used for 60 s, then renewed in the background. `fresh` asks again before any change.
- While somebody of an organization has Beetle open, Beetle listens to that organization's stream of changes with the token of one of them, best an admin's. One stream for each organization, at most 40 in all; the others go by the 60 s. An event only means "read again": the organization is read with the sign-in of that stream, and where that isn't an admin's, everybody else who has Beetle open is asked about too. Who an admin doesn't see any more is out. A lost stream is opened again after 1 to 30 seconds.
- No answer: chatting and calls go on with the last known answer for up to 24 hours. Everything that changes something is refused with 503 `organizations_unavailable`. A clear "no longer a member" counts at once.
- Silicons run on without anybody signed in. Their owner is the organization.

### The door

`runner/door.py` sits in front of what the apps bring a silicon, in `beetle_runner.py`. Beetle (`server/door.js`) hands the runner what it goes by at the start and at each change: `{org, open, people:[uuid and id], guests:[id], says}`, where `people` is "everyone" or a list. A private message from somebody else isn't given to the silicon: it is answered with `says`, once a day. A call is declined with the same words. Their reactions and voicemails stay out too.

- A group only ever holds a silicon that said yes to it, or that somebody who manages it brought in. So everyone in it is heard. Anyone can begin a conversation of several with a silicon, so there it hears who may, and the others once it wrote there itself.
- Whom it wrote to, whom it answered and who was let out is remembered in the silicon's own folder (`beetle-door.json`), by id, without a word of what was said. Somebody let out isn't let in again by the reply that was under way.
- A runner that can't judge something leaves it out, and says so in the silicon's log.

## 7. Data

All in files, as now.

| File | Shape | Notes |
| --- | --- | --- |
| `records/silicons/<handle>/spec.json` | adds `owner:"org:acme"`, `maker:{uuid,id,name}`, `use:{who:null\|"everyone"\|"chosen", teams:[id], people:[uuid]}`, `open:false` | Goes with the silicon when it is removed |
| `records/homes/o_acme.json` | as an individual's | |
| `orgs/<org_id>.json` | `{v:1, org_id, use:"everyone"\|"chosen", guests:"admins"\|"managers"\|"everyone", rights:{home:{teams,people},usage:{…},configure:{…},make:{teams,people,by:{"<uuid or team>":"<admin's uuid>"}}}, made_at, by}` | Written when something differs from the start values. People by uuid, teams by id |
| `org-links.json` | `{links:[{id,token,org,by:{uuid,id,name},teams:[],ask,max,used,ends_at,off,made_at,joined:[{uuid,at}]}], asked:[{id,link,who,handle,note,at}], no:[{link,uuid,at}]}` | Secret. `no`: who wasn't let in, until they close it, at most 30 days. Links ended over 30 days ago are dropped |
| `invites.json` | each link adds `ends_at, max, used, ask, off`; `no:[{invite,handle,who:{uuid,id},at}]` as above | Missing means as today: no end, for anyone |
| `people.json` | `{"<uuid>":{id, file?, chose:"individual"\|"organization"\|"guest"\|null, at}}` | `file` only for a work account: its files go by its uuid, so a new handle keeps them and the old handle's next holder has none of them |
| `ended.json` | `{"<sign-in's id>":{account, why, at}}` | So a device can say why it was signed out. 30 days |
| `org-copies.json` | The last answers of Organizations, and `left:{"<uuid>":{id,name,at}}` for each organization | So a restart while it doesn't answer locks nobody out, and the log can name who left. Names of who left: 12 months, as the log |
| `notify/<person>.json` | `{mute:null\|{until:ISO\|null,calls:true}, quiet:null\|{days:[1..7],from:"22:00",to:"07:00",tz,calls:false}}` | |
| `org-activity/<org_id>/<day>.jsonl` | one line for each person, device kind, silicon and day, written again through the day: `{who,uuid,device,app,silicon,sent,got,calls,seconds,first,last}` | 90 days, then deleted |
| `org-log/<org_id>/<month>.jsonl` | `{id,at,by:{uuid,id,name},what,about,text}` | Beetle's own changes. 12 months. Whom `text` names besides `by` is in `about`: `person`, `guest` or `who`, and `name` |
| `sessions.json` | as it is; adds `device:{kind,app}`, `blocked?` | An older Beetle reads it |
| In memory | open streams | |

**Who deletes their account** stays in an organization's log and activity for as long as those are kept: they are the organization's record. **Of somebody under 18 nothing stays** (`org-forget.js`): their activity goes, and the log goes on without them, as "Somebody made Quill." What they made stays the organization's, and the links they made end.

**Coming in.** At the first start, `people.json` is written once: everybody with a sign-in, a Home, a silicon or a phone gets `chose:"individual"` for their individual account. No other file is touched. Nobody is signed out.

**From now on a work account has no Home of its own.** Its Home is the organization's, made the first time somebody with `configure` connects a model account.

**The way back.** An older Beetle skips silicons with a dot and files it doesn't know. Individuals go on as before. Organizations' silicons stand still, and run again with the newer version. Limits on a silicon's links (`ends_at`, `max`, `ask`) mean nothing to an older Beetle, so going back first puts such links aside, while Beetle is stopped: `node deploy/links-aside.js <data>`. With `--back` they come in again under the newer Beetle.

## 8. Several accounts on one device

Each account is a sign-in of its own (`sid`), as today. What is new is that a device holds several.

### Web

| Cookie | Holds |
| --- | --- |
| `beetle_sid` | The account used last. As today |
| `beetle_also` | The other sign-ins, joined with dots, at most 9. HttpOnly, Secure, SameSite=Lax, 60 days |

Every request says which account it is for, in this order:

1. the header `Beetle-Account: c:alex.acme`, which `api()` in `web/ui.js` always sends;
2. `?as=c:alex.acme`, for addresses a header can't be given to: EventSource, downloads, and frames;
3. for a GET alone, the page’s own address in `Referer`, `/@alex.acme/…`, or `/open/…?as=c:alex.acme` for a page that shows a file: pictures, videos, downloads and what frames load;
4. none of these: `beetle_sid`.

The server looks among the sign-ins in the two cookies. None for that account: 401 `account_not_here` with `details.account`. It never falls back to another one, so a message can't go out from the wrong account.

**Page address.** A tab is for one account: `/@alex.acme/#/s/pebble.acme`. `/` opens the account used last, and people with one account stay at `/`. Two tabs can hold two accounts. All files of the page have addresses from the top (`/app.js`), so nothing moves.

**Switching** changes the address with `history.replaceState`, puts the other account's remembered list on screen, and runs `boot()` again. No page load. The server answers `/@<handle>/` with the page, whoever asks. `beetle:last`, `beetle.prefs`, kept tokens and dock keys get the account in their name; for the individual account the old names are read once and kept.

### Apps

A list of sign-ins `{base, sid, accountId}` and which is in use, kept where the one is kept today. The first start of the new version turns the one into a list of one. Requests carry `Cookie: beetle_sid=<its sid>` as today. Requests marked **device** in section 9 also carry `beetle_also` with the others.

| | Keeps it in | Changes |
| --- | --- | --- |
| Apple | `Session.swift`, Keychain | `SessionStore` with a list; `Api` and `Repo` for each account; pushes whose `for` is any account in the list count (`NotificationService`, `Notify`, `CallKitCenter`, `NotifyKit`) |
| Android | `data/Store.kt`, Keystore | the same; `push/Push.kt` |
| Windows | `Beetle.Core/Session.cs`, DPAPI | the same; a folder for each account is there already |

What is stored on the device (chats, drafts, keys for words, preferences) is kept apart for each account. Signing out deletes that account's alone. "One device" settings (device id, appearance, who may use the Mac's screen) stay single.

### Streams, "used last" and pushes

- **One stream for each page or app,** however many accounts: `GET /api/feed?tab=…&beside=1`. Events of the account in use are as today. Those of the others come with `for:"c:alex.acme"`, and only these types: `message, message.gone, receipt, invitations, attention, calls, call.ring, call.on, call.gone, call.offer, call.offer.gone, rail.unread, notify`. Browsers allow few connections to one host, so there is never one for each account.
- **Used last** belongs to the device. `POST /api/feed/:tab/here` counts for every account of that stream. So a phone in use gets the ring of all of them, and the computer stays quiet, as now with one.
- **Push.** Each account registers the device with its own sign-in, as today; the request carries the other sign-ins in `beetle_also`. A push token is taken away from other accounts unless their sign-ins are in the same request's cookies. So signing in as somebody else still ends the first one's pushes, and accounts side by side keep theirs. Every push already says `for`.
- **The app's number** is the sum over its accounts that aren't muted.

### Signing out

One account, or all. The others stay. A page whose account was signed out elsewhere opens the one used before it, or the sign-in page if it was the last.

## 9. The API

Everything under `/api/` works for the account of the request (section 8). Errors are as they are: `{error:{code,message,hint,details}}`. Times are ISO strings. New clients send `Beetle-Knows: orgs`.

### Errors that are new

| Status and code | When | What an app does |
| --- | --- | --- |
| 401 `account_not_here` | That account isn't signed in on this device | Takes it off the list, or offers to sign in |
| 403 `no_right` | `details:{right}` | Says the message. Reads `/api/me` again |
| 403 `not_in_organization` | They left or were removed | "No longer a member" |
| 403 `organization_blocks_app` | `details:{org,app}`. Every address of that account answers it, but for `/api/me`, this device's accounts, signing out and what has to do with their own data | "Blocked by the organization". The message names the organization and the app. **Try again** reads `/api/me` |
| 403 `individual_only` | Making or joining an organization with a work account | Offers the individual account |
| 403 `organization_only` | `/api/org…` with an individual account | Doesn't happen in an app that goes by `/api/me` |
| 409 `organizations_sign_in` | The sign-in has no token for Organizations; `details:{start}` is the address | "Sign in again" |
| 409 `home_not_ready` | As today. In an organization the hint says whether this person can connect an account or has to ask | Step 1 of 4.3 |
| 409 `too_many_accounts` | An eleventh account on one device | Says the message |
| 409 `in_organization` | Somebody of the organization is let in to one of its silicons as a guest; `details:{id}` | Offers 4.14 in place of it |
| 409 `by_team_or_everyone` | A silicon is taken back from somebody who has it by their team, their role or as everyone; `details:{why}` | Offers 4.14 |
| 409 `ask_first` | An older app opens a link that asks first | Says the message |
| 409 `handle_taken`, `org_taken`, `already_member`, `already_invited`, `last_owner`, `changed` | As they say. `changed`: somebody else changed it, read it again | On the field, or reads again |
| 410 `link_over` | A link that ended, for whatever reason | One text |
| 429 `too_many` | `details:{again_at}` | Says when |
| 503 `organizations_unavailable` | No answer from there | The line on top. Tries again after 5, 15, 60 s |

Other errors from Silicon Organizations come through with their code and message.

### Signing in

| Address | What |
| --- | --- |
| `GET /auth/start?add=1&want=<account id>&back=<path>` | Opens "Choose your account". On return the new sign-in joins the others. Without `add` as today |
| `GET /auth/app?app=&challenge=&add=1&want=` | The same for apps. `POST /api/auth/app/redeem` answers `{sid, account}` as today; the app adds it and compares with what it wanted |
| `GET /auth/start?again=1&back=` | As today: asks again for all apps. Renews the same account's sign-in |
| `POST /api/auth/logout` `{all?:true}` **device** | Signs out this account, or all of this device. → `{ok, next:"<account id>"\|null}` |

On the web the browser comes back to the page of the account that was added, `/@alex.acme/`, with the `#…` of `back`. Another account than the one wanted: `/@<its handle>/#/signed-in?want=c:alex.acme`.

**An app's web views.** `GET /auth/open` gets the sign-in of the account in use as today. With the header `Beetle-Knows: orgs` the web view goes over to that account, whichever it was signed in with before, and holds no other.

### `GET /api/me`, added fields

```jsonc
{
  "account": { "uuid": "…", "id": "c:alex.acme", "kind": "carbon", "display_name": "Alex", "pfp_url": "…", "timezone": "…" },
  "member": true,                       // without Beetle-Knows: false for a work account, see "Older apps"
  "start": null,                        // "choose": show 4.2. "later": came by a link to one silicon; show 4.2 once they want a Home or a silicon
  "space": { "kind": "organization", "name": "Acme", "org_id": "acme", "logo_url": "…" },   // or {kind:"individual", name:"Individual"}
  "org": {                              // null for an individual
    "org_id": "acme", "name": "Acme", "logo_url": "…",
    "role": "owner",                    // owner | admin | member
    "manage_admins": true,
    "teams": [{ "id": "t_1", "name": "Design", "admin": true }],
    "state": "ok",                      // ok | old (Organizations didn't answer the last time it was asked) | sign_in (no token for changes) | blocked
    "fresh_at": "2027-01-02T10:00:00Z"
  },
  "can": { "home": true, "usage": true, "configure": true, "make": true, "ask": false, "invite": true, "members": "all",
           "teams": true, "team_admin": ["t_1"], "settings": true, "activity": "all", "security": true, "owners": true, "bring": true },
           // members: "all" | "some"; activity: "all" | "teams" | "own"
  "home_made": true                     // false: the first silicon starts with step 1
}
```

Individuals get `can` too, all true but what is for organizations alone. Apps show and hide by `can`, never by role.

`POST /api/me/start` `{as:"individual"|"organization"}` → the new `/api/me`. Anyone with an individual account. Can be called again to add the other.

### Accounts on this device

| Address | Answer |
| --- | --- |
| `GET /api/device/accounts` **device** | `{max:10, accounts:[DeviceAccount], orgs:[{org_id,name,logo_url,work_account:{id,uuid},role}], invites:[Invite], away?:true, individual:null\|{id, chosen:false}}`. The account used last is first. `orgs`: those the person is in that aren't signed in here. `away`: Organizations didn't say. `individual`: there is a sign-in, but they never chose one |
| `POST /api/device/accounts/use` `{account}` **device** | Web: makes it the one `/` opens. → `{ok}` |

`DeviceAccount` = `{account:{uuid,id,kind,display_name,pfp_url}, space, role:null|"owner"|"admin"|"member", chosen, state:"ok"|"ended"|"blocked", why?, unread:{chats,calls}, notify:{muted,muted_until,quiet_now}, last_used}`.

- `chosen:false`: an individual sign-in of somebody who only uses an organization. Not a row, but "Make an individual account".
- `state:"ended"`: signed out from somewhere else. `why` is `signed_out`, `by_admin`, `removed` or `ended`. The row goes when they sign in with it again, or with `POST /api/auth/logout` and the header `Beetle-Account` naming it. Shown for 30 days.
- `state:"blocked"`: `why` is the app the organization doesn't allow. The sign-in isn't over: **an app keeps it**. Asking for this list, or for `/api/me`, looks whether the app is allowed now.

### Making and joining organizations. From an individual account

| Address | Request | Answer | Errors |
| --- | --- | --- | --- |
| `GET /api/orgs` | | `{orgs:[{org_id,name,logo_url,work_account,role}], invites:[Invite]}` | `organizations_sign_in` |
| `GET /api/orgs/available?id=acme&name=` | | `{id, available, why?, ideas:["acme-hq"]}` | |
| `POST /api/orgs/logo` | the picture, `Content-Type` PNG, JPEG or WebP, up to 2 MB | `{logo_id, url, ends_at}` | 413, 415, `too_many` |
| `POST /api/orgs` | `{key, org_id, name, handle, logo_id?}` | 201 `{org:{org_id,name,logo_url}, work_account:{id,uuid}, next:"/auth/start?add=1&want=…"}`. The same `key` gives the same answer | `org_taken`, `individual_only` |
| `GET /api/orgs/making?key=` | | `{state:"none"\|"pending"\|"complete", …}` as above when complete | |
| `GET /api/org-invites/:id` | | `Invite` | 404, 403 `other_account` |
| `POST /api/org-invites/:id/accept` · `/decline` | `{}` | `{org, work_account, next}` · `{ok}` | `link_over`, `handle_taken` |
| `GET /api/org-links/:token` open to all | | `{org:{org_id,name,logo_url}, by:{name,pfp}, teams:["Design"], ask, ends_at, me:null\|{id, state:"new"\|"member"\|"asked"\|"no"\|"individual_only", handle:"bea", sign_in?}}` | `link_over`, `too_many` |
| `GET /api/org-links/:token/handle?handle=bea` | | `{handle, available, why?}` | |
| `POST /api/org-links/:token/join` | `{handle, note?}` | `{state:"in", org, work_account, next}` or `{state:"asked"}` | `link_over`, `handle_taken`, `already_member`, `individual_only`, `organizations_sign_in` |
| `DELETE /api/org-links/:token/join` | | takes the question back, or closes a no. `{ok}` | |

`Invite` = `{id, org_id, org_name, logo_url, handle, teams, by:{name}, ends_at, url, accept_url}`; `url` is `…/#/org/invite/<id>`, `accept_url` the page of Silicon Organizations. `teams` and `by.name` can be empty where Organizations doesn't say them to who is invited.

**A no.** Who asked and wasn't let in finds `me.state:"no"` where `"asked"` was: at `GET /api/org-links/:token` for an organization, at `GET /api/invites/:token` for one silicon. It is only *that* it was a no, never who said it or why, and it is at the link they asked by, also when that link ended or was switched off meanwhile. **OK** closes it with `DELETE /api/org-links/:token/join` or `DELETE /api/invites/:token/accept`; then the state is `"new"` again, or the link is over. Reading it doesn't close it, so it survives a reload. It also goes when they ask again or come in, and after 30 days; of a link that was removed nothing is left to show it at. A question they took back themself, or whose link ended before anybody answered, is no `"no"`. Open pages and apps of theirs get `accounts` the moment it is said: whoever shows "You asked to join" or "You asked to talk to Quill" reads the link again then. There is no push for it.

`sign_in` on a link's `me`: this sign-in is from before organizations. It is the address that asks Silicon Accounts once more, before joining.

**How a link lets somebody in.** Beetle has Organizations invite exactly this account with the **maker's own** sign-in, then accepts with the joiner's. The maker's role is checked at that moment: if they may not invite any more, the link is over. If the maker is signed in nowhere, or the link asks first, the person waits, and the sign-in of whoever lets them in is used. Never another person's without their doing. If the joiner is signed out by the time somebody says yes, the invitation waits for them and they accept it themself. Each join is in the log, with the link and its maker.

### The organization of the account: `/api/org`

All need a work account, else 403 `organization_only`. "Who" is the right needed. What Silicon Organizations refuses is refused here too, with its message.

| Address | Who | Request → answer |
| --- | --- | --- |
| `GET /api/org` | all | → `{org:{org_id,name,logo_url,made_at,version}, me, can, settings:{use,guests,rights}, counts:{members,teams,silicons,guests,waiting}, admins_manage_teams, state, apps_url?}`. `apps_url`, for owners and admins: where Silicon Organizations sets which apps people may use. `settings` only with the right `settings`. `counts.members` and `.guests` are null for who doesn't see all |
| `PATCH /api/org` | `settings` | `{name?, logo_id?, admins_manage_teams?, version?}` → the same. `logo_id:null` takes the photo away. The third is for owners. With a `version` that isn't the newest: 409 `changed` |
| `PATCH /api/org/settings` | `settings` | `{use?, guests?, rights?:{home?:{teams,people},…}}` → `{settings}`. A right given replaces the one there |
| `GET /api/org/members?q=&team=&role=` | all | → `{members:[Member], all:true\|false}`. `all:false`: the person sees only some |
| `GET /api/org/members/:uuid` | all, for whom they see | → `Member` + `{silicons:[{handle,name,why}], rights?:{home:"admin"\|"team:t_1"\|"person"\|null,…}, me, sign_ins?, may_sign_out?, activity?}`. `activity` is the last 30 days, in the shape of `/api/org/activity` |
| `PATCH /api/org/members/:uuid` | `members` changes | `{handle?, admin?, manage_admins?, teams?:[id], team_admin?:[id]}` → `Member` |
| `PUT /api/org/members/:uuid/silicons/:h` · `DELETE` | manages it | Lets this person use it, or takes it back. → `{silicons}`. 409 `by_team_or_everyone` when it doesn't come from them being let in |
| `DELETE /api/org/members/:uuid` | `members` changes | → `{ok}` |
| `GET /api/org/members/:uuid/sign-ins` | `security`, or oneself | → `{items:[{id, device:{kind:"mac"\|"iphone"\|"ipad"\|"android"\|"windows"\|"web", app:"1.4.0"\|null, name:"Chrome on Mac"\|null}, since, last_seen, here:bool, this:bool}], may_sign_out}`. `here`: in use now. `this`: the very one that asks. `id` isn't the sign-in itself |
| `DELETE /api/org/members/:uuid/sign-ins/:id` · `DELETE …/sign-ins` | `security`, or oneself | → `{ok, ended:2}` |
| `GET /api/org/sign-ins` · `DELETE /api/org/sign-ins` | `security` · owners | → `{people:[{uuid,id,name,pfp,role,may_sign_out,items:[as above]}]}` · everyone but oneself → `{ok, ended}` |
| `GET /api/org/teams` | all | → `{teams:[{id,name,description,members:[uuid],admins:[uuid],admin_team,silicons:[handle],rights:["home"]}]}` |
| `POST /api/org/teams` | `teams` | `{name,description?,members?}` → 201 team |
| `PATCH /api/org/teams/:id` | `teams`, or its team admins for members | `{name?,description?,add?:[uuid],remove?:[uuid],admins?:[uuid]}` → team |
| `DELETE /api/org/teams/:id` | `teams` | → `{ok, silicons:[handle]}`: those that were only for it |
| `GET /api/org/invites` | `invite` | → `{invites:[Invite+{to,status:"pending"\|"expired"\|"declined"\|"cancelled",admin,sent_at}], links:[Link], asked:[{id,who:{id,name,pfp},handle,note,teams,at,link}]}` |
| `POST /api/org/invites` | `invite` | `{key, people:[{to, handle, teams?, admin?}]}`, up to 20 → `{results:[{to, ok, invite?, error?}]}` |
| `POST /api/org/invites/:id/again` · `DELETE /api/org/invites/:id` | `invite` | → `{invite}` · `{ok}` |
| `POST /api/org/links` | `invite` | `{teams?, ends_at?, max?, ask?}` → 201 `Link` = `{id,url,teams,by,ask,max,used,ends_at,state:"on"\|"off"\|"over"\|"by_hand",why?,made_at}`. `why`: `off`, `maker` (they may not invite any more), `ended`, `used_up`, `maker_signed_out`. Without `ends_at` it lasts 7 days; `ends_at:null` has no end |
| `PATCH /api/org/links/:id` | its maker, `settings` | `{teams?,ends_at?,max?,ask?,off?,renew?:true}` → `Link`. Renewing makes whoever renews its maker |
| `POST /api/org/asked/:id` | `invite` | `{answer:"yes"\|"no"}` → `{ok, joined}`. `joined:false` after a yes: they are signed out, and an invitation waits for them |
| `GET /api/org/silicons` | all | → `{silicons:[Silicon+{use, for:"Design, Mila", guests_count}], elsewhere?:[{uuid,id,name,pfp}]}`; the three for who manages it, `elsewhere` with `bring` |
| `POST /api/org/silicons/bring` | `bring` | `{uuid}` → the silicon. Gives it a new key |
| `POST /api/org/silicon-requests` | `ask` | `{name, handle?, about}` → `{id, state:"waiting"}`. Answered in today's `/api/silicon-requests…` by owners and admins |
| `GET /api/org/guests` · `DELETE /api/org/guests/:id?silicon=` | `settings`, or manages it | → `{guests:[{id,name,pfp,silicon:{handle,name,pfp,seed},by:{uuid,id,name},since}]}` · `{ok}` |
| `GET /api/org/activity?from=&to=&person=&team=` | by `can.activity` | → `{from, to, people:[{uuid,id,name,pfp,last_seen,days,sent,got,calls,seconds,devices:["mac"],silicons:[{handle,name,sent,got,calls,seconds}]}], by_day:[{day,sent,calls,seconds,people}]}`. Who left keeps their name |
| `GET /api/org/log?before=&person=&team=&limit=100` · `/api/org/log.csv` | `activity` all or teams; any member with `person=` their own uuid | → `{items:[{id,at,by,what,about,text,from:"beetle"\|"organizations"}], before, missing?:"organizations", why?:"admins_only"}`. A member reads only lines they did or that are about them. Where somebody else did it, `by` is `{uuid:null,id:null,name:"Somebody"}` and the text says "Somebody signed Theo Park out everywhere.": who it was is for admins. Silicon Organizations may keep its own lines for admins; then `missing` comes with `why:"admins_only"`. `before` is given back as it is; null at the end. Go by it and not by how many lines came: what Beetle and Organizations both noted is there once, so a page can be shorter than `limit`, or empty. Who left keeps their name; one that was never known is "Somebody" |
| `GET /api/org/owners` | owners; who was offered it | → `{owners:[Member], offers:[{id,to,by,at,mine}], votes:[{id,about,by,yes:[uuid],no:[uuid],needed,of,also_remove,ends_at,mine}]}`. `mine`: offered to me · started by me |
| `POST /api/org/owners` | owners; `accept` and `decline`: who was offered it | `{do:"offer"\|"accept"\|"decline"\|"step_down"\|"vote"\|"yes"\|"no"\|"cancel", person?, id?, also_remove?}` → the same. `also_remove:false`: the vote takes ownership alone; otherwise they leave the organization too |
| `POST /api/org/leave` | all | `{handle}` typed to confirm → `{ok, next}` as signing out |

`Member` = `{uuid,id,handle,name,pfp,role,manage_admins,teams:[{id,name,admin}],joined_at,last_seen?,here?}`. People only. An email address never comes back.

`last_seen`, `here` and `activity` are only there for who may see that person's activity; `sign_ins` and `rights` for admins and oneself.

**Before somebody closes their account** the server asks `onLeaving(session)` (`server/routes-orgs.js`): `[{org_id, name, role, last_owner, others, must:"offer_ownership"|"sign_in"|null, …}]`. An organization never ends because somebody goes. Its only owner offers ownership to somebody else first; `sign_in` means that only their work account can tell, and it isn't signed in here.

### Silicons: what changes

`GET /api/silicons` for a work account: every silicon of the organization the person may use, and those elsewhere that they were let in to. Each silicon adds:

```jsonc
{
  "handle": "pebble.acme", "id": "si:pebble.acme",
  "owner": "org:acme",
  "role": "custodian",                         // custodian: manages it. guest: uses it
  "org": { "org_id": "acme", "name": "Acme" }, // null for an individual's
  "maker": { "id": "c:alex.acme", "name": "Alex" },   // and "as": { id, name }, made in that admin's name. Not for guests
  "why": "everyone",
  "can": { "use": true, "manage": true, "log": true, "files": true, "who": true, "guests": true, "remove": true }
}
```

| Address | Change |
| --- | --- |
| `GET /api/ids/available?id=si:pebble` | For a work account it asks about `si:pebble.acme`, and answers that `id` |
| `POST /api/silicons` | Adds `use:{who,teams,people}`. `handle` without the organization. 202 `{request:{id, state}}` when it became a request: the admin in whose name they make silicons is signed in nowhere |
| `GET /api/silicon-requests` | In an organization: what waits for its owners and admins, and one's own. Each adds `org, mine, may_answer, answeredBy`, and `silicon` is a person (`kind:"carbon"`) where a person asked. `title` and `says` speak to who reads them ("You asked for Heron", "They told you: …"). A "no" that came with a reason has it in `reason` too, for individuals as well |
| `GET /api/silicons/:h/who` (`who`) | → `{use, org_use:"everyone", open, people:[{uuid,id,name,pfp,why}], all, guests:[…]}` |
| `PUT /api/silicons/:h/who` (`who`) | `{use?, open?}` → the same with `lost:["Bea"]` |
| `POST /api/silicons/:h/share` | `{action:"link"}` also takes `ends_at, max, ask, off`. In an organization only with `guests` |
| `GET /api/silicons/:h/share` | The link's row in `invites` adds `url, by, ends_at, max, used, ask, state`; guests add `by`; `asked:[{id,who,note,at}]` |
| `POST /api/silicons/:h/share/asked/:id` | `{answer:"yes"\|"no"}` → the same |
| `GET /api/invites/:token` | Adds `org:{name,logo_url}`, `ask`, `ends_at`, and `me.state:"new"\|"asked"\|"no"\|"in"` ("A no" above) |
| `POST /api/invites/:token/accept` | May answer `{state:"asked"}` to apps that say `Beetle-Knows: orgs`. To others 409 `ask_first` with a message to open the link in a browser |
| `DELETE /api/invites/:token/accept` | New. Takes the question back, or closes a no. `{ok}` |
| `DELETE /api/silicons/:h` | Needs `remove`. `deleteAccount` closes its account at Silicon Organizations |
| `…/files`, `…/file`, `…/logs…`, `…/minds`, `…/models/now` | Need `manage` or `log`. Opening a work log in an organization is in the log, once in half an hour for each person and silicon |

### Home: what changes

The same addresses; for a work account they are the organization's Home.

| Right | Addresses |
| --- | --- |
| `home` | `GET /api/home`, `/targets`, `/followers`, `/models`, `/routing` |
| `usage` | `meters` and everything about use in `GET /api/home`. Left out without it, with `usage:false` |
| `configure` | All others, and `POST /api/home/chats…` |
| `make` or `configure` | `GET /api/blueprint`, `POST /api/blueprint/check` |

`GET /api/home` adds `{key_name:"Acme's Home"|"Your Home", made:true|false, can:{usage,configure}}`, for individuals too. With `made:false` nothing is made by reading it. `POST /api/home/connect` makes it.

### Notifications

`GET /api/notify` · `PUT /api/notify` `{mute?, quiet?}` with the shapes of section 7. For the account of the request. Times in the person's time zone. Turning mute off: `mute:null`.

### The feed

`GET /api/feed?tab=&says=1&as=&beside=1` **device**. New events:

| Type | Fields | Meaning |
| --- | --- | --- |
| any of the types in section 8 | `for` | Belongs to another account of this device. A `message` also has `chat:{key,title,kind,id,uuid,seed,pfp,muted,says}`, as the page doesn't have that account's list: also when its chat comes into the list only with this message. `says` is the words as the list shows them (`last.text`). A muted chat's isn't notified of. One that waits in Requests has `request:true` and no `chat`: `invitations` tells of it. Nothing comes from somebody they blocked in that account |
| `calls` | `for, ringing, on, offers` | Once for each other account, as the stream opens |
| `me` | | Read `/api/me` again: role, teams, rights or the organization changed |
| `org` | `change:"profile"\|"members"\|"teams"\|"invites"\|"silicons"\|"settings"\|"owners"` | Read that page again if it is open. `silicons` also comes when somebody asks to talk to one silicon, is answered, or a guest comes or goes: to everybody who may let guests in to it, also in an individual account |
| `accounts` | | The device's accounts changed: one joined, or its role, its id or its organization's name is another one, or an invitation came: read `/api/device/accounts`. Also when they asked to come in and weren't let in: a page that waits for that reads its link again. Accounts are known by `uuid`, as an id can change |
| `account.gone` | `for, why:"signed_out"\|"by_admin"\|"removed"\|"left"\|"ended"\|"blocked", name` | That account has ended here. The stream goes on if the account in use hasn't, and closes if it has. What the page shows of it goes. With `blocked` the sign-in is kept, and `accounts` comes once the app is allowed again |
| `notify` | `for?, mute, quiet` | Changed on another device |
| `rail` | `item`, as today | Also when a silicon comes into their list: an admin chose them, or they were let in as a guest, by a link, by name or by email. A page that says "You asked to talk to Quill" can go on then |
| `rail.gone` | `key:"s:pebble.acme"`, as today | Also when a silicon isn't theirs any more. If its chat is open, it closes and says so (section 4); the silicon's `/events` ends, and every address of it answers 403 `no_right` |
| `rail.unread` | `for, chats, calls` | Another account's numbers: as the stream opens, and whenever they change |

`POST /api/feed/:tab/here` is said once, for the account in use; it counts for all of the stream. When the account in use changes, the page opens its stream anew with the same `tab`, and the old one closes. An app that adds an account opens it anew too; a browser's other tabs get the new one by themselves. When somebody gets another handle, the streams of that account close after `accounts`, and are opened again with the new id.

`attention` stays what decides whether a device makes a sound. Mute and quiet hours work through its `how` and `rings`, so older apps follow them too.

### A silicon's question, and an answer that failed

For every account, not only an organization's:

- `GET /api/phone` `requests[]` has `title` ("Pebble would like to use your calendar") and `text` ("On Pixel. Pebble says: “To plan your week.” It belongs to Acme."). `says` is both in one, for apps from before. A part's `about` is a sentence that begins with "It can", without a full stop at its end.
- A failed answer in a chat (`error`) is a sentence for people. Where Beetle words it, it also has `cause`: `stopped` (the silicon stopped halfway; offer **Ask again**) or `start` (it couldn't begin), and with `start` the `detail`, for **What happened**.

### Push

`PUT /api/phone/devices/:device` is a **device** request: for each account, with its own sign-in in `beetle_sid` and the others in `beetle_also`. Only so do accounts side by side keep the same token. An app that knows this page says `can.orgs:true` there.

It also says `machine`, 64 hex digits that are the same for every install on one machine and another for each account; left out when the app can't read it. Under another id it is the same device, put on or signed in to anew: the new entry takes the old one's place, what silicons were allowed there is not taken over, and the old sign-in ends if nothing else is on it. Two copies open at once stay two. Beetle never says `machine` to anybody. A sign-in that ends takes its computers off the list; a phone's entry is hidden until the same install signs in again. It is hidden too once Google or Apple says that the app is gone from it, until that phone asks anything here again.

No new fields: `for` is there already, and an app knows the names of its accounts. Two new types, only to devices with `can.orgs:true`, so an older app never shows one it doesn't understand:

| `type` | Fields | What the app does |
| --- | --- | --- |
| `org` | `for, what, open, at, quiet?, words?` | Shows a notification; a tap opens `open` in the account `for` |
| `account.gone` | `for, why` | Sent once, then the token is dropped. The app takes the account away, and its notifications. With `why:"blocked"` the token stays, nothing else is sent until the app is allowed, and the app keeps the sign-in |

`what` is `asked` (somebody asks to come in, to the organization or to a silicon), `let_in` (they were), `silicon_asked` (a person asks for a silicon), `silicon_answered` (they got one, or a no) or `owner_offer`. `words` is `{title, text}`, sealed like a message's: with the phone's `words_key`, and as additional data `<for>\norg:<what>\n<at>`. Without a key there are none, and the app says a sentence of its own for `what`. To an iPhone it is an alert that the app's extension fills in the same way.

A muted account sends no pushes, except a ring where calls are let through. In quiet hours pushes say `quiet:true`, as they do today beside a computer in use, and there is no ring. The server sees to both, on every device of the account.

### Older apps

They send no `Beetle-Knows`. For them:

- An individual account: everything as today. Nobody new is held up by **Choose**; making a silicon counts as choosing Individual.
- A work account: `member:false`. So they chat, call, and get notifications with the silicons they may use, and have no pages for a Home or for making silicons. Every silicon has `role:"guest"`, and `owner` is the maker's id.
- A new line in the app's own list of news says that organizations need the newer version.
- One account on a device, pushes and quiet hours as today.

## 10. How fast things take effect

| What | In Beetle | Done at Silicon Organizations' own site |
| --- | --- | --- |
| An admin signs a member out | At once | – |
| A member is removed, or leaves | At once | Seconds while somebody of the organization has Beetle open; otherwise within 60 s of the person's next step |
| Role or teams change | At once | The same |
| A silicon is taken back | At once | – |
| A right to the Home is taken back | At once | – |
| The organization blocks an app | – | At the next renewal of their sign-in, within the hour |

"At once" means, in this order, when a **sign-in ends**: the next request gets 401; the streams get `account.gone` and close within a second; push gets `account.gone` and the token is dropped; a call they are in through Beetle ends for them; links they made stop (removed) or wait for a hand (signed out). Chats stay with Silicon DM and aren't deleted.

When an **organization blocks an app**, nothing of Beetle works for its accounts from the next renewal on: requests say so, the streams get `account.gone` with `why:"blocked"`, and pushes stop. The sign-in is kept, and everything goes on by itself once the app is allowed again.

When a **silicon is taken back**: it leaves their list on all devices within a second, the chat closes with "Pebble isn't available to you any more", a call with it ends, and the door keeps later messages out. It isn't in the list as an ordinary chat of Silicon DM either. An answer being written is finished but not shown. Messages already sent are in Silicon DM and stay there. Its access to their phone or computer ends at the same moment.

## 11. What silicons of one Home share

The silicons of one Home share one file system, and can see each other's files. That is how a Home is meant, for one person and for an organization. In an organization it means: **who can use a silicon decides who talks to it. It doesn't keep what it knows from the other silicons of the Home.**

The app says so in plain words, where somebody decides something by it:

| Where | Words |
| --- | --- |
| Where the Home is set up (4.3, step 1) and in Settings → Home and usage | "Acme's silicons share one Home and can read each other's files." |
| Where a silicon is made (4.14, and step 2 of 4.3) | The same, and "So tell a silicon only what people who use the others may know too." |
| Where somebody limits who can use one: under "Only who I choose", for as long as it is chosen | "Only these people can talk to Pebble. Acme's other silicons can still read its files, so don't keep secrets in it." |

## 12. Needed from outside Beetle

**Needed**

1. **Beetle's registration at Silicon Accounts:** add `silicon-organizations` to its apps, with the reason people read: "To show your organizations, invite people and manage teams." Nothing else in the registration changes. It signs nobody out; only a sign-in under way in that moment has to be started again. `BEETLE_INTERFACE_APPS` and its default get the same app, in the same release.
2. **Check what the Organizations app requires at sign-in** in its own registration. If it required an email, work accounts without one couldn't sign in to Beetle.
3. **One real invitation by email** through Silicon Organizations, before the release.

**Sign-ins from before** have no token for Organizations. Beetle asks for it once, when the person opens something that needs it (4.4, 4.5, 4.9, organization settings), with the address there is, `/auth/start?again=1`. Never by itself and never by signing out. Who doesn't want it goes on as before. Work accounts from before chat without it; role and teams are read through the integration addresses.

**Good to have; Beetle works without them**

| Where | What | Until then |
| --- | --- | --- |
| Accounts | Leave out an app the organization blocks, and say so, in place of refusing the whole sign-in | Beetle explains it |
| Accounts | Take the wanted account in the address of the picker | Beetle says which to choose, and checks |
| Accounts | After accepting an emailed invitation, a button back to where it came from | The invitation also shows in Beetle |
| Organizations | Invite and accept in one step, without an email, for join links | Who joins by a link also gets Organizations' email. The joining page says "You may also get an email. You can ignore it." |
| Organizations | Let an app read the full list of members for an organization without an admin's sign-in | Members see part, admins all |

Nothing is needed from DM, Ring or Briefcase: to them work accounts are accounts like any other.

## 13. Who builds what

The server comes first, with its stand-in, so that the apps can be built against something that answers.

| Thread | Owns | Starts |
| --- | --- | --- |
| **Server** (this one) | `server/**`, `runner/**`, `deploy/**`, `test/**`, `apps/beetle-interface/**`, `web/docs/**`, `docs/organizations.md`, `docs/upstream.md` | Now |
| **Web** | `web/**` but `web/docs`, `site/**` | With the stand-in |
| **Apple** | `apps/apple/**`, `apps/ios/**`, `apps/macos/**` | With the stand-in |
| **Android** | `apps/android/**` | With the stand-in |
| **Windows** | `apps/windows/**` | With the stand-in |

Nobody changes another's files. Somebody who needs the contract changed says so to the product manager; the server thread changes this document and the code in one commit. `server/features.js` is the server's; the app threads send their line.

**The server's order.** 1 `may.js`, names with a dot, every caller, with no organization yet: individuals' tests all pass unchanged. 2 The stand-in and the shapes of section 9 with real answers from it. **The apps start here.** 3 Several accounts, feed, push. 4 Links, guests, activity, security. 5 The door, requests. 6 Blocked apps, no answer from Organizations, the way back.

**The stand-in.** `npm run dev:orgs` starts Beetle at `http://127.0.0.1:4848` and, beside it, stand-ins for Silicon Accounts, Organizations and DM (`BEETLE_PORT` moves both). It prints an address for each of its people. Everything starts anew each time. Signing in works the real way too: the page to choose an account is the stand-in's.

| Account | Who |
| --- | --- |
| `c:dev`, `c:dev.acme`, `c:dev.globex` | One person: an individual, owner of Acme, member of Globex (muted). Also in Northwind, not signed in, and invited to Initech |
| `c:ana.acme` | Admin who may change admins |
| `c:omar.acme` | The other owner. Not signed in |
| `c:ines.acme` | Looks after the team Support |
| `c:mila.acme` | In Operations: sees the Home, makes silicons in Dev's name. Made Quill |
| `c:bochen.acme`, `c:theo.acme` | In Design · in Support, may only ask for silicons |
| `c:sam` | An individual, guest of Quill, who also wrote to both of Dev's accounts |
| `c:noor` | New: has chosen nothing yet |
| `c:lee`, `c:rosa`, `c:kim` | Invited as an admin · waits to be let in · invited by email |

| Address | Does |
| --- | --- |
| `GET /api/dev/accounts?as=c:dev.acme,c:dev&to=/` | Signs this browser in with these, the first used last, and goes there. Without `as`: who there is |
| `POST /api/dev/accounts` `{accounts:["c:dev.acme"]}` | The same for an app → `{accounts:[{id, sid}]}` |
| `POST /api/dev/orgs` `{away?, blocked?, role?, removed?, sign_in?, new?}` | Puts on each state of section 4 for the account of the request: Organizations doesn't answer · an app is blocked · another role · taken out · a sign-in from before organizations · first time. `false` ends it |
| `POST /api/dev/orgs/event` `{type, account?, …}` | `message`, `ring`, `invite`, `org`, `me`, `accounts`, `account.gone`, `notify`, `rail.unread`: one of the feed's events, a message or a ring, also for another account |
| `GET /api/dev/leaving` | What stands in the way of closing this account |

Silicons answer with one sentence of their own; models and calls aren't there (a ring is only the event).

**In each app, in this order:** the list of sign-ins; account menu and switching; notifications with `for`; choosing and first page; joining; organization settings; who can use a silicon; activity. Web also owns the pages before signing in. On iPhone, iPad and Mac the screens are shared SwiftUI in `apps/apple/Shared`.

**New files, so that merges stay small.** Web: `accounts.js`, `start.js`, `org.js`, `org-people.js`, `org-links.js`, `org-access.js`, `org-activity.js`, `orgs.css`. Apple: `Shared/Accounts/`, `Shared/Org/`. Android: `accounts/`, `org/`. Windows: `Beetle.Core/Accounts.cs`, `Beetle.Core/Org/`, `Beetle.App/Org/`.

## 14. Risks and tests

| Risk | What we do | Test |
| --- | --- | --- |
| Something of an individual changes | Step 1 changes no answer | The whole suite as it is, and all answers of `/api/silicons`, `/api/home`, `/api/me` of an individual compared before and after |
| A place still compares owners, and somebody sees too much | `org:` matches no account; one place answers | The test that reads the sources. The table of section 3 as a test: every address against owner, admin, team admin, member, guest, somebody else |
| A message goes out from the wrong account | Every request names its account; never a fallback | Two accounts, switching while a send is under way; a tab whose account was signed out |
| A notification for the wrong account, or none | `for`, checked against the list of sign-ins | One device with three accounts; one signs out; another person signs in |
| An admin's token is used for somebody else's wish | Only in two cases, both said on the page: a link uses its maker's, `make` the admin's who gave it. Both in the log | Maker loses the role, signs out, is removed |
| Link guessed or passed on | 40 random hex digits, an end, a number, asking first; 30 tries an hour for each address | Over, used up, off, two people at once for the last place |
| Organizations slow or away | Short copy, 24 hours for chatting, no changes | Stand-in with no answer, slow answers, 500s, an old answer |
| Organizations' limit of streams | One for each organization in use, at most 40 | 100 organizations in the stand-in |
| A member is removed but still in somewhere | Section 10 | Open stream, call, push, running answer, native app that is closed |
| A rename or a handle given to somebody new | Files by uuid | Rename, then a new person with the old handle: sees nothing old |
| Dotted names in units, folders, the root helper | One pattern; the helper checks it itself | Helper's tests with good and bad names; a run on a Linux machine with systemd before the release |
| An organization blocks one of Beetle's apps | Its own page | The stand-in refuses at sign-in and at renewal |
| The whole team in one Home: memory | Organizations' Homes have limits of their own, `BEETLE_ORG_HOME_MEMORY` (2G) and `BEETLE_ORG_HOME_CPU` (150%), handed to `deploy/beetle-home`, and held there to what root allows one Home (`HOME_MEMORY_CEILING`, `HOME_CPU_CEILING` in `/etc/beetle/home.conf`) | Ten silicons at work in one Home on the Linux machine |
| Older apps | `member:false`, roles they know | The last released app of each system against the new server |
| Idle requests grow with accounts | One stream; nothing is asked on a timer | `test/idle.test.js` with five accounts has the same limits as with one |
| Going back | Section 7 | The last release started on data written by the new one |

Files: `test/standins/organizations.js`; `test/may.test.js`, `orgs.test.js`, `org-links.test.js`, `org-activity.test.js`, `device-accounts.test.js`, `notify.test.js`, `org-listen.test.js`, `org-taken.test.js`, `org-pushes.test.js`, `org-away.test.js`, `door.test.js`, `names.test.js`, `org-way-back.test.js`.

## 15. Decided, and to be checked

**Decided**

| Question | Answer |
| --- | --- |
| Walls between the silicons of an organization | None. They share one Home and one file system, and the app says so (section 11) |
| May somebody without the role make silicons in the name of the admin who gave them the right? | Yes. The page shows whose name it is, and it is in the log. When that admin can't be asked, it becomes a request |
| Does an organization's silicon turn away people who weren't let in? | Yes. "Anyone can write to it" opens it |
| How long is activity kept? | 90 days; changes 12 months |
| A memory limit of its own for organizations' Homes | Yes, a setting: `BEETLE_ORG_HOME_MEMORY` and `BEETLE_ORG_HOME_CPU` |
| Who opens a silicon's work log? | Who manages it. Each opening is in the log, and the joining page says so |
| May members invite others to the organization? | No, as at Silicon Organizations. They can be given a link by an admin |

**Only seen with the real services** (the stand-ins can't show it)

- What the Organizations app requires at sign-in (section 12).
- Organizations lists an invitation sent to an email when the sign-in carries that same email. Whether Beetle's sign-in does for everyone; otherwise it is found at `#/org/invite/<id>`.
- Units and folders with a dot on a real Linux machine.
- That a phone's push service and its call screen take three accounts with one token.
- The door (section 6): a stranger writes to an organization's silicon and calls it, once each.
