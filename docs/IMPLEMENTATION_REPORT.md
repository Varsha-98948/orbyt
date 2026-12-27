# Implementation report

27 December 2026

## In short

The rebuild work is done. It is tested locally, and on a temporary copy of the production database with live Neon Auth. **The latest work, described first below, came after that and has only run locally. It is not committed, production is not migrated, and nothing is deployed.** Those steps need the approvals at the end.

Of the 77 audit findings, 67 are fixed and proven, 5 are fixed with part of the proof missing, 3 are partly done and 2 wait for access.

## What changed

**Latest: themes, own modes, sharing and ChatGPT** (local only, needs migration `0003`)
- Six themes, each dark and light, with a backdrop that moves with the pointer: Horizon, Aurora, Deep, Contour, Phosphor and Press.
- Modes are the user's own: name, colour, symbol and order. Personal always exists. New users start with only that.
- A page can be shared with people by email, to read or edit, and with a private link. Changes by others appear within seconds.
- Study with ChatGPT: a notepad that stays on top of ChatGPT. Pasted answers keep their headings, lists, tables and code.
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
| Lint | No errors, 10 warnings |
| Server and client tests | 216 pass, 1 skipped (stop signal; Linux only) |
| Browser tests | 70 pass |
| Accessibility rules (WCAG 2.2 AA, automatic) | Pass on every screen checked, in all six themes, light and dark |
| Production build | Pass |

These use a real Postgres and a real Better Auth server running locally. The results on Neon are below.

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

## Not verified

- Migration `0003`, sharing, own modes and the themes on Neon.
- The notepad beside the real ChatGPT while signed in there, and its window that stays on top. The tests use an ordinary window.
- Emails arriving in a real inbox. The codes and links were checked, not the delivery.
- Anything on a hosted service, including schedules and shutdown.
- Restoring a Neon branch, which is the way back after the production migration.
- Safari, Firefox, a real phone, a Mac keyboard, and a screen reader used by a person.
- Voice input in the assistant.
- CI on GitHub.

## Remaining issues

- `npm audit` still lists 11 packages, all inside Neon's sign-in library. Its newest version has the same ones. The parts concerned are not loaded by Orbyt's server.
- The page list has no paging, and search has no index. Both were fast with 3,000 pages.
- A leftover `demo_items` table stays until the owner agrees to delete it.
- There is no error tracker or alerting.
- The editor has no rich text or images. The assistant understands set phrases, not free language.

## Needed to launch

Steps are in [DEPLOYMENT.md](DEPLOYMENT.md).

1. Approval to commit and push.
2. A Northflank project in Singapore, about $5–6 a month, and access to it.
3. The site address, to add to Neon Auth's trusted domains.
4. An email sender (SMTP) for reset links and codes.
5. A decision on whether sign-in needs a confirmed email address.
6. A rehearsal of migration `0003` on a temporary branch, then approval to make a backup branch and migrate the production database.
7. Approval to deploy, and to remove the old `orbyt-api` service.
