# Architecture

One Node process serves the built React app and its API. Neon provides Postgres and sign-in. There are no other services.

```
Browser ── sign in, get a token ──────────► Neon Auth
   │                                          │ public keys (JWKS)
   └── /api/* with the token ──► Node server ◄┘
                                   │  ├─ API
                                   │  ├─ static files (dist/)
                                   │  └─ scheduler
                                   └──► Neon Postgres (over HTTP)
```

## Where things are

| Folder | Holds |
| --- | --- |
| `server/routes` | HTTP endpoints: read input, call a service, shape the answer |
| `server/services` | Rules and SQL for pages, modes, sharing, interface settings, recipes, scheduling, connections, holidays, notifications, the assistant |
| `server/lib` | Database access, sign-in checks, migrations, HTTP helpers, validation, dates, sending to other websites |
| `migrations` | Numbered SQL files, the only place that changes the schema |
| `src/screens`, `src/dialogs`, `src/shell` | What the user sees: screens, dialogs, and the frame around them |
| `src/editor` | The block editor, its saving, the read-only view of a page, reading pasted text, marks, tables, code colours and formulas |
| `src/study` | The small notepad that stays on top of ChatGPT |
| `src/dashboard` | The home screen: tiles, arranging them, and what they show |
| `src/help` | The tour, the guide and the shortcuts |
| `src/state` | Signed-in session, loaded workspace, messages |
| `src/ui`, `src/styles` | Shared components and design tokens |
| `src/lib` | API client, router, dates, commands, types |
| `dev` | The local database and sign-in server used by `npm run dev` and the tests |

The server is JavaScript with types in JSDoc, checked by `tsc`, so it runs without a build step.

## Signing in

1. The browser signs in with Neon Auth through `@neondatabase/auth` and receives a token signed by Neon, valid for 15 minutes. The client library renews it.
2. Every API request carries the token. `src/lib/http.ts` renews it once after a 401. If that fails, the app asks for the password again without leaving the screen, so unsaved text survives.
3. `server/lib/auth.js` checks the signature against Neon's public keys, plus the issuer, audience, expiry and algorithm. It then checks that the user still has a live session and is not banned, so signing out takes effect at once.
4. The user's identity comes only from that check. No endpoint accepts a user ID from the browser.

If the keys or the database can't be reached, the answer is 503, not 401, so an outage never looks like being signed out.

## Data ownership

Every row belongs to a user, and every query filters on the signed-in user's ID. The one exception is a shared page; `server/services/sharing.js` is the only place that decides who may open one.

`scripts/app-role.sql` creates a database role that can work with Orbyt's rows but can't change tables, accounts or migrations. The production server should connect with it.

## API conventions

- Paths start with `/api/workspace`. `GET /bootstrap` returns everything needed to start.
- Success is `{ ok: true, … }`. Failure is `{ ok: false, code, error }`, where `error` can be shown to the user.
- 400 bad input, 401 not signed in, 404 not found *or not yours*, 409 out of date, 413 too large, 429 too many requests, 503 try again.
- Bodies are limited to 1 MB. Requests are limited per user and per address. The counters are in memory, so each process counts separately.
- `/api/health` says the process is alive. `/api/ready` says it can reach the database.

## Saving a page

Each open page has one `PageDocument` (`src/editor/pageDocument.ts`), which lives outside React so that leaving the screen can't discard it.

- Changes are saved after a short pause, and at once when leaving the page or hiding the tab.
- Only one save runs at a time. Later typing waits for it and goes in the next.
- Unsaved text is also kept in the browser, per user, until the server confirms it.
- A failed save keeps the text and tries again by itself, and there is a button to try now.
- Each page has a revision number. The server applies a save only if it is based on the current one, in a single all-or-nothing statement. Otherwise it answers 409 with the newer version.
- After a 409, changes to different blocks are merged. If both sides changed the same block, the user chooses, and the other version goes to the page history.
- If loading fails, the page is not editable, so an empty page can't replace a real one.

Undo and redo cover the whole page and live in the same object, so they also know what was added from the study window. A run of typing is one step. The history is dropped when a version from elsewhere arrives, because going back past it would undo someone else's work.

Marks such as bold are stored as the characters that make them (`**bold**`), so a page is always plain text underneath. The editor draws the marks over a plain text field; `src/editor/caret.ts` and `offsetAt` translate between what is drawn and what is stored. A block's nesting is a number in its properties, and what sits inside a toggle is whatever follows it at a deeper level. A table is text with tabs and line breaks.

Blocks keep their IDs between saves, so tasks shown on the home screen stay linked.

## Working without a connection

The cloud is the only complete copy. A device keeps nothing but what it has not been able to send, in [the outbox](../src/offline/outbox.ts).

- **With a connection** a change goes straight to the server, as before, with an id in `X-Operation-Id`. The server notes the id once the change is made (`workspace_operations`, kept for 90 days).
- **Without one** the change is stored first and then shown: in IndexedDB in a browser, in SQLite in the desktop app. This covers new pages, page text, names, icons, moves and pins, tasks, deadlines and switching modes. Everything else says that it needs a connection.
- **When a page is closed or reloaded**, there is no time to wait for either. Whatever may not be stored yet is written to `localStorage` in one step, and the next start takes it over from there.
- **Afterwards** the changes are sent in order, one tab at a time. A second try carries `X-Operation-Again`, and the server answers without repeating what it has done. Passing faults are tried again after 2 to 60 seconds, only while something waits.
- **Conflicts.** Each change carries what its fields held before. If one holds something else by now, the server answers 409 and the person chooses. Later changes to the same thing wait for that. Page text keeps its own rules (see above): merged when different blocks changed, asked about otherwise.
- **Whose it is.** Entries are stored and read per person, and are sent only when the sign-in token is that person's. Signing out leaves them on the device for next time, after a warning.

If Orbyt opens without a connection, it offers a place to write for whoever was last signed in. Their pages are not kept on the device. A browser still has to load the website first; the desktop app brings its files along.

## Desktop app

See [DESKTOP.md](DESKTOP.md). `vite build --mode desktop` makes the same interface with the website's address built in. The API answers its one origin, `https://tauri.localhost`, across origins: with tokens, never with cookies.

## Sharing a page

- **With a person:** the owner gives an email address and a role, view or edit. It counts only for someone who signed in with that address and *confirmed* it. Orbyt sends no email; the owner passes on the address of the page. Someone who may edit can change the title, icon and text, but not move, share or delete the page. The mode, links and other pages of the owner are never sent to them.
- **With a link:** `/s/<token>` shows that one page to anyone, without its owner or anything around it. The token is random. Turning the link off ends it, and turning it on again makes a new one.
- **Both at once:** while a shared page is open, the app asks every 5 seconds whether it changed, and stops after two minutes without activity. Edits by two people go through the same merging as edits in two tabs.

Pages inside a shared page are not shared.

A whole mode is shared the same way, in `workspace_mode_members`. It covers every page in the mode, now and later. Someone who may edit can also add pages to it; those belong to the owner. Deadlines, recipes and the home screen are not shared.

## Notifications

`workspace_notifications` holds facts, such as who shared which page; the app turns them into sentences. `once` stops the same thing from being announced twice. An invite counts only once the address is confirmed, like the page itself. Edits by one person to one page become one notice a day. The app asks for news once a minute, only while its tab is visible and in use.

## Modes

A mode is a name, a tone and a symbol in `workspace_modes`. Pages, deadlines, recipes and the open mode refer to it by name with foreign keys, so a rename reaches all of them. Personal can't be renamed or deleted, and takes over what was in a deleted mode.

Blueprints, which came before sharing and custom modes, are gone from the app. Their tables are untouched and are part of the data export.

## Connections

- **Out:** a recipe step posts a message to an address the user pasted. Such an address must never reach the server's own network, so `server/lib/outbound.js` looks the name up, checks every answer, connects to exactly the checked address, allows only https without a port, and follows no redirects. Addresses are secrets: the app never sends one back to the browser in full.
- **In:** `POST /api/hooks/<token>` queues a run of one recipe. The token is the only key and can be replaced. What was sent can be used as `{{name}}` in the steps. Calls are limited in size and number, and wait their turn, because a recipe runs once at a time.
- **Calendar:** `GET /api/calendar/<token>.ics` lists the user's deadlines until it is turned off.

## Home screen

A home is a list of tiles per mode, kept in the interface settings: a type, a title, a width and what the tile needs, such as a date. `server/services/interface.js` checks each one, and `src/dashboard/catalogue.ts` says what can be added.

## Calendar and holidays

The calendar tile (`src/dashboard/Calendar.tsx`, key `agenda`) shows a month with deadlines and holidays. `GET /api/workspace/holidays?year=&country=` gives a year, the weeks before it and the first months of the next. Without a country the server takes the one of the user's time zone; a choice is kept in the tile's settings.

`server/services/holidays.js` reads the public holiday calendars that Google publishes for each country. They need no account or key, and nothing about the user is sent. Each country is asked for once a day and kept in memory for everyone. If the source is down, the last answer stays in use; if there is none, the calendar still works and says that holidays can't be loaded. `server/lib/ics.js` reads the format.

## Study with ChatGPT

ChatGPT doesn't allow other sites to show it inside them. So a small notepad (Document Picture-in-Picture; an ordinary small window where the browser lacks that) stays on top while the user is in ChatGPT. The page itself stays where it was. What is pasted or dropped on the notepad lands at the end of the page. What was copied is offered when the user comes back, but only if they once allowed Orbyt to read the clipboard.

Orbyt has no connection to an account there and pays for nothing. ChatGPT gets only what the user sends: a question they type, or words they select and ask about. It travels in the address that is opened.

`src/editor/importText.ts` turns pasted HTML or Markdown into blocks. HTML is parsed without running anything in it, and only text is kept. Formulas arrive as LaTeX and become readable characters (`math.ts`).

## Scheduled recipes

The database decides what is due, not a timer in memory.

- `workspace_recipes.next_run_at` holds the next time, worked out in the user's time zone, including clock changes.
- The scheduler looks for due recipes and claims each in one statement. Unique indexes allow one active run per recipe and one run per scheduled time, so several servers can't run it twice.
- A run keeps a heartbeat. If its server dies, another picks it up after about two minutes and skips the steps already done.
- Temporary failures are tried up to three times. Every run is listed under Automations, History.
- After downtime, a recipe that was due recently runs late. One missed long ago is recorded as missed and does not run.

The process must stay running. A host that stops idle processes would stop schedules too.

## Migrations

`npm run db:migrate -- --env <environment>` runs the files in `migrations` in order, each in a transaction, and records a checksum. The database is marked with its environment, and both the migration tool and the server refuse a database marked for another one. `0001_baseline.sql` can be run on a database made by earlier versions: it creates only what is missing.

There are no "down" files. To go back, restore the Neon branch made before migrating; see [DEPLOYMENT.md](DEPLOYMENT.md).

## Design system

Tokens are in `src/styles/tokens.css`, with light and dark values side by side. Dark is the default. `data-tone` sets the colours of a mode for everything inside it. The colours that mark a mode were checked together for colour-blind readers; check again after changing one.

`data-look` is the theme. Six are quiet: paper, colour and type, nothing more. Eight are worlds of their own, each in one file in `src/styles/worlds`: it may change paper, type, corners, edges, shadows and how things move, but never what a token means or where a control can be found. Each world has one drawing behind the page, a small WebGL shader in `src/ui/scenes.ts`. It is gentle unless the user asks for the full one, follows the pointer, stands still with reduced motion, and leaves plain colour if WebGL is missing. `LookArt.tsx` draws the small pictures in the picker.

On top of a theme come the user's own choices (`src/state/style.ts`): colours, fonts, corners, sizes, movement and the place of the bar. They are kept in the browser. Colours that would make text hard to read are shifted until it isn't.

The bar (`src/shell/Dock.tsx`) is an orbit at the bottom: the button in the middle is the open mode, and the others swing out around it. It can also be a sidebar on the left or right.

To add a world: an entry in `LOOKS` (`src/state/ui.ts`), a stylesheet, a scene and a picture. The browser tests check contrast and small screens for each one. The build turns `light-dark()` into variables that are fixed where they are declared, so look at the production build too. The `sky` class is for things on the frame, and `lit` and `glow` draw the edge of the sheet.

Movement is in `src/ui/motion.ts` and the easing tokens. Dialogs are sheets on a spring (`src/ui/sheet.ts`): they can be pulled by the head and thrown away. Menus grow from the button they belong to. Everything works without movement when reduced motion is asked for, and everything that can be dragged or swiped also has a button or menu item. Deleting for good needs the button to be held (`src/ui/HoldButton.tsx`); the keyboard and assistive technology can do the same.

Shared components in `src/ui` cover buttons, fields, dialogs, menus, tabs, messages and empty, loading and error states. Dialogs use the browser's own `<dialog>`.
