# Implementation report

27 December 2026

## In short

The rebuild work is done. It is tested locally, and on a temporary copy of the production database with live Neon Auth. **The newest round, the desktop app and work without a connection, is on the branch `web-and-desktop`. Production is not migrated, and nothing is deployed or released.** Those steps need the approvals at the end.

Of the 77 audit findings, 67 are fixed and proven, 5 are fixed with part of the proof missing, 3 are partly done and 2 wait for access.

## What changed

**Latest: a desktop app, work without a connection, and hosting on Vercel** (on the branch `web-and-desktop`, needs migration `0006`)
- A Tauri 2 app for Windows around the same interface. It opens without the website. GitHub compiles it; it has not been installed and tried yet.
- Without a connection, new pages, writing, names, moves, pins, tasks and deadlines are kept on the device, shown as such, and sent afterwards: once each, in order, and only for the person who made them. If somebody changed the same thing meanwhile, the person chooses.
- `/download` offers the newest published release from GitHub. Until there is one, it says that the app is coming.
- A version tag builds the installers and leaves a draft release. A person publishes it.
- The same server code runs as one Vercel Function in Singapore. Northflank stays possible.
- The animated background holds still on computers without a graphics card. Before, moving the pointer there kept more than eight processor cores busy. Some browsers call drawing on the processor fast, so Orbyt also looks at the name of the driver.
- CI on GitHub builds before it tests, and runs the browser tests in four parts. Its first run had failed for these reasons.
- Text typed right before a reload is kept again. The work on offline writing had made that depend on time that a closing page doesn't have.
- A swipe on the mode button counts while the last change of mode is still being animated.

**Before that: an orbit, a dashboard, and one's own look** (committed by the owner, needs migration `0005`)
- The bar is an orbit: the open mode is in the middle, and the others swing out around it. It can still be a sidebar.
- Home is a dashboard of 11 kinds of tile that are dragged, stretched and coloured. Choosing a theme is in Settings.
- A calendar with the holidays of more than 60 countries and the user's deadlines, without any setup. A version that connected Google accounts and other calendars was built and removed again before release, because it needed setup by the owner.
- A whole mode can be shared. Adding a mode asks first. A mode can have any emoji and any colour.
- Six quiet themes beside the eight worlds, whose backgrounds are calmer. Own colours, fonts, corners, sizes and movement, saved looks, and codes to share them.
- Pages and modes have a menu on right-click. A pinned page has a filled pin.
- Toggle lists are one press away and fold together. The ChatGPT notepad is small again and the page stays where it is. It has one field to ask or to write a note, and a new question clears the old one. The quiz buttons are gone.
- Moving a page to another mode takes its sub-pages along, so none stays shared by accident.

**Before that: worlds, a fuller editor, news from friends, help and connections** (committed by the owner, needs migration `0004`; the study window has since been replaced)
- Eight themes that share nothing but the layout: Obsidian, Ink, Toon, Clay, Arcade, Sketchbook, Desktop and Neon, each dark and light. They replace the six before them.
- New blocks: toggle, quote, callout, table and divider, and coloured code. Lines can sit inside each other. Words can be bold, italic, struck, highlighted, code or a link, from a bar above the selection or the keyboard.
- Undo and redo for the whole page, with buttons.
- Shared: one place for every page that more than one person can open. A bell tells of invites, edits, first openings, due deadlines and failed automations.
- Study with ChatGPT opens the page and ChatGPT side by side. Copied answers are offered to the page. Formulas and code languages now survive.
- Help: a one-minute tour, a searchable guide, shortcuts, and first steps on the home screen.
- Connections: recipes can send to Discord, Slack, Zapier, Make, IFTTT, n8n or any webhook, and other websites can start a recipe. Calendars can follow deadlines.
- Dialogs are sheets on a spring that can be pulled and thrown away.

**Before that: own modes, sharing and ChatGPT** (committed by the owner, needs migration `0003`)
- Modes are the user's own: name, colour, symbol and order. Personal always exists. New users start with only that.
- A page can be shared with people by email, to read or edit, and with a private link. Changes by others appear within seconds.
- A notepad that stays on top of ChatGPT. Pasted answers keep their headings, lists, tables and code.
- Blueprints are gone from the app. Saved ones are still in the database and in the data export.

**Security and accounts**
- Sign-in is checked on the server with Neon's public keys for every request, and signing out takes effect at once.
- Password reset, password change, email confirmation, data export and workspace deletion exist.
- Request limits, security headers, and a database role with fewer rights.

**Keeping people's work safe**
- Saves are all-or-nothing and one at a time. Text is kept in the browser until the server confirms it.
- If a page changed somewhere else, the changes are merged, or the user chooses. The other version goes to history.
- Deleted pages go to a trash for 30 days.

**Features**
- Search, Ctrl+K, home and sidebar reset, and customisation work and are remembered.
- Scheduled recipes run in the user's time zone, survive restarts, retry, and never run twice for one time.
- New users start with a short welcome and a few example pages. Every screen has an address.

**Interface**
- One design system in light and dark, with new screens throughout. Every control fits on phones and tablets.
- Every screen is a dark sheet with light coming over its edge, and each mode has its own tone. Lists can be dragged, rows can be swiped on a phone, and deleting for good needs a held button. This came after the rehearsal on Neon below, and has only been run on the local database.

**Engineering**
- The two very large files are now small modules. The database has numbered migrations. CI is ready.

## Test results

| Check | Result |
| --- | --- |
| Types | Pass |
| Lint | No errors, 29 warnings, all style advice |
| Server and client tests | 358 pass, 1 skipped (stop signal; Linux only) |
| Browser tests | All 138 pass, in the browser that CI uses, limited to four processor threads for two tests at a time |
| Accessibility rules (WCAG 2.2 AA, automatic) | Pass on every screen checked, in all 14 themes, light and dark |
| Production build | Pass |

These use a real Postgres and a real Better Auth server running locally. Studying was also tried once with the real ChatGPT, signed out, in Chrome. The results on Neon are below.

## Speed

| | Before | Now |
| --- | --- | --- |
| Database calls on the first request after a start | 48 extra | 0 extra |
| Database calls to save 50 blocks | About 50 | 2 |
| Script for the first screen, compressed | 161 KB, in one file, sent uncompressed | About 140 KB, in cached parts, sent compressed |
| Main content on a slowed phone | Not measured | 1.7 s first visit, 0.7 s after (measured before the last redesign) |

## Rehearsal on Neon

On 27 December 2026 the migrations and the app were run on a temporary Neon branch copied from production, with that branch's own live Neon Auth. Production was not written to. The real server ran on a developer's computer, using the restricted `orbyt_app` role.

**Migrations**

| Check | Result |
| --- | --- |
| Time for both migrations | 2.6 s |
| Running them again | Nothing to do |
| Running them with the wrong environment name | Refused |
| Rows that existed before | Every value unchanged, after the migration and again after all testing |
| Links between records | 30 foreign keys checked, no broken ones |
| Schema compared with a new local database | The same, apart from the old `demo_items` table, which was kept |
| Existing pages, blocks, deadlines, recipes, blueprints and saved setups | All open through the new app |
| Errors | None |

**The app**

| Check | Result |
| --- | --- |
| Sign-up, sign-in, reset, codes, password change, sign-out | Pass with live Neon Auth |
| Invalid, altered and foreign sign-in tokens | Refused |
| 20 first requests at once | One workspace |
| 20 different saves of one page at once, three times | One wins each time, the others are told, nothing is mixed |
| Scheduled recipe, real clock, two servers, one restarted | Ran once, 0.8 s after its time |
| Browser tests | Each of the 46 passed on the copy. In the last full run 45 passed; see below |

In that last run the recipe test failed. Its shortcut changes the database directly, which does not wake the sleeping scheduler. It passed in the run before, and the real-clock test covers the same thing. The computer also went to sleep during the run; the server reported the lost connection and recovered.

**Speed**, from a computer 91 ms away from the database. A server in Singapore will be much closer.

| | Typical | Slowest of 15 |
| --- | --- | --- |
| Open the app | 260 ms | 566 ms |
| Open a page | 177 ms | 227 ms |
| Save | 188 ms | 410 ms |
| Search | 193 ms | 254 ms |

**Different from local testing.** Neon runs Postgres 18.7, the local copy 19. Neon Auth stores email codes hashed. The real delay showed three faults that never appeared locally. All are fixed, with tests:

- Renaming a page with Enter while its text was still loading was not saved.
- "What links here" could show nothing if opened during a rename.
- Of ten tasks added to one page in the same moment, four were refused. The user was told, and nothing was lost.

**Later the same day**, migrations `0003` to `0006` ran on the same copy in 2.3 seconds. Every page, block, deadline, recipe and account was identical afterwards. With the Vercel function and real Neon Auth in front of it, signing up, staying signed in, saving, starting offline, sending a note later, the schedule address and signing out worked.

## Not verified

- The desktop app itself: compiling it, its window, its installer and signing in inside it. Its interface was tried in Chrome from the app's own address, with real Neon Auth and the Neon copy.
- The release and schedule workflows on GitHub, and the corrected CI.
- What came with migrations `0003` to `0005`, on Neon. The migrations themselves were rehearsed.
- Holidays on a hosted service. The real source was read for India from this computer, and checked for the other countries.
- Studying while signed in to ChatGPT, and the notepad window that stays on top.
- A message arriving in a real Discord, Slack, Zapier, Make, IFTTT or n8n account, and a real calendar following the deadlines. The tests stand in for the other side.
- Emails arriving in a real inbox. The codes and links were checked, not the delivery.
- Anything on a hosted service, including schedules and shutdown.
- Restoring a Neon branch, which is the way back after the production migration.
- Safari, Firefox, a real phone, a Mac keyboard, and a screen reader used by a person.
- Voice input in the assistant.

## Remaining issues

- `npm audit` still lists 11 packages, all inside Neon's sign-in library. Its newest version has the same ones. The parts concerned are not loaded by Orbyt's server.
- The page list has no paging, and search has no index. Both were fast with 3,000 pages.
- A leftover `demo_items` table stays until the owner agrees to delete it.
- There is no error tracker or alerting.
- The editor has no images; they need file storage. Connections use webhook addresses. The assistant understands set phrases, not free language.

## Needed to launch

Steps are in [DEPLOYMENT.md](DEPLOYMENT.md).

1. Approval to commit and push.
2. A Vercel project (free, for personal use), or a Northflank project in Singapore (about $5–6 a month).
3. The site address, to add to Neon Auth's trusted domains together with `https://tauri.localhost`.
4. An email sender (SMTP) for reset links and codes.
5. A decision on whether sign-in needs a confirmed email address.
6. Approval to make a backup branch and migrate the production database. All four migrations are rehearsed.
7. Approval to deploy, and to remove the old `orbyt-api` service.
8. For the desktop app: the repository variables in [DESKTOP.md](DESKTOP.md), a version tag, a try of the installer on another computer, and approval to publish the draft.
