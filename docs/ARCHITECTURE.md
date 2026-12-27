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
| `server/services` | Rules and SQL for pages, modes, sharing, interface settings, recipes, scheduling, the assistant |
| `server/lib` | Database access, sign-in checks, migrations, HTTP helpers, validation, dates |
| `migrations` | Numbered SQL files, the only place that changes the schema |
| `src/screens`, `src/dialogs`, `src/shell` | What the user sees: screens, dialogs, and the frame around them |
| `src/editor` | The block editor, its saving, the read-only view of a page, and reading pasted text |
| `src/study` | The notepad that floats over ChatGPT |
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

Blocks keep their IDs between saves, so tasks shown on the home screen stay linked.

## Sharing a page

- **With a person:** the owner gives an email address and a role, view or edit. It counts only for someone who signed in with that address and *confirmed* it. Orbyt sends no email; the owner passes on the address of the page. Someone who may edit can change the title, icon and text, but not move, share or delete the page. The mode, links and other pages of the owner are never sent to them.
- **With a link:** `/s/<token>` shows that one page to anyone, without its owner or anything around it. The token is random. Turning the link off ends it, and turning it on again makes a new one.
- **Both at once:** while a shared page is open, the app asks every 5 seconds whether it changed, and stops after two minutes without activity. Edits by two people go through the same merging as edits in two tabs.

Pages inside a shared page are not shared.

## Modes

A mode is a name, a tone and a symbol in `workspace_modes`. Pages, deadlines, recipes and the open mode refer to it by name with foreign keys, so a rename reaches all of them. Personal can't be renamed or deleted, and takes over what was in a deleted mode.

Blueprints, which came before sharing and custom modes, are gone from the app. Their tables are untouched and are part of the data export.

## Study with ChatGPT

ChatGPT doesn't allow other sites to show it inside them, so Orbyt opens a small notepad window that stays on top (Document Picture-in-Picture), or an ordinary window where the browser has no such thing. It is drawn by the same React app and writes through the same page document as the editor. Nothing is sent to ChatGPT except a question the user types, in the address that is opened, or a block they choose "Ask ChatGPT about this" for.

`src/editor/importText.ts` turns pasted HTML or Markdown into blocks. HTML is parsed without running anything in it, and only text is kept.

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

One idea runs through every screen: a dark sheet with light coming over its edge. The light stands where the sun is in the day (`src/ui/sun.ts`), and its colour is the colour of action. On the home screen and before signing in, the edge is curved.

Tokens are in `src/styles/tokens.css`, with light and dark values side by side. Dark is the default. `data-tone` sets the colours of a mode for everything inside it. `data-look` is the theme: it may change the paper, type, corners and light, but never what a token means. The build turns `light-dark()` into variables that are fixed where they are declared, so check every look in the production build, in light too. The `sky` class is for things on the dark frame, which stays dark in both themes, and `lit` and `glow` draw the edge. The colours that mark a mode were checked together for colour-blind readers; check again after changing one. Each look draws its own moving backdrop in `src/ui/Backdrop.tsx`, one small WebGL shader. It is calmed wherever there is text, stands still with reduced motion, and leaves plain colour if WebGL is missing. The title of a screen or dialog and large figures use Bodoni Moda in most looks; everything else uses Schibsted Grotesk.

Movement is in `src/ui/motion.ts` and the easing tokens. Everything works without it when reduced motion is asked for, and everything that can be dragged or swiped also has a button or menu item. Deleting for good needs the button to be held (`src/ui/HoldButton.tsx`); the keyboard and assistive technology can do the same. Shared components in `src/ui` cover buttons, fields, dialogs, menus, tabs, messages and empty, loading and error states. Dialogs use the browser's own `<dialog>`. Shadows are used only for things that float.
