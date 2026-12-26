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
| `server/services` | Rules and SQL for pages, interface settings, recipes, blueprints, scheduling, the assistant |
| `server/lib` | Database access, sign-in checks, migrations, HTTP helpers, validation, dates |
| `migrations` | Numbered SQL files, the only place that changes the schema |
| `src/screens`, `src/dialogs`, `src/shell` | What the user sees: screens, dialogs, and the frame around them |
| `src/editor` | The block editor and its saving |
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

Every row belongs to a user, and every query filters on the signed-in user's ID. The one exception is a shared blueprint: it can be read (or edited, if allowed) by a person whose *confirmed* email address it was shared with.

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

## Blueprints and setups

A **setup** is the live home and sidebar of a user. A **blueprint** is a stored copy. Using one copies it into a mode, and keeps the previous setup so it can be undone. Editing a blueprint's name or description never touches its stored setup; replacing that is a separate choice. A version number stops two editors from overwriting each other.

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

Tokens are in `src/styles/tokens.css`, with light and dark values side by side. Each mode has one colour, which becomes the accent while it is active. Shared components in `src/ui` cover buttons, fields, dialogs, menus, tabs, messages and empty, loading and error states. Dialogs use the browser's own `<dialog>`. Shadows are used only for things that float.
