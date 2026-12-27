# Orbyt

One workspace for notes, tasks, deadlines and routines, split into modes you make yourself, such as College or Office, that each keep their own pages, home screen and colour.

- **Pages** made of blocks: text, headings, lists, tasks, toggles, quotes, callouts, code, tables and dividers. With formatting, undo and redo, links between pages, history, a map and a trash
- **Home** is a dashboard for each mode: your day, tasks, deadlines, pages, notes, links, countdowns and more, in tiles you move, stretch and colour
- **A calendar** on the home screen with your deadlines and the holidays of more than 60 countries. It needs no setup
- **Search and commands** from anywhere with Ctrl+K (⌘K on a Mac)
- **Automations** that run when you ask, on a schedule, or when another website calls
- **Connections** to Discord, Slack, Zapier, Make, IFTTT, n8n or any webhook, and a calendar address for deadlines
- **Sharing**: a page or a whole mode with people by email address, to read or to edit, or a page with anyone through a private link. **Shared** gathers everything that more than one person can open
- **Notifications** when someone shares, opens or edits a page, when something is due, and when an automation fails
- **Study with ChatGPT**: a small notepad stays on top of ChatGPT. Copied answers go into your page with their headings, tables, formulas and code
- **The look**: six quiet themes and eight worlds, each dark and light, with your own colours, fonts, corners and sizes on top. Save a look, or send it to a friend as a code
- **Without a connection** you can keep writing. Changes stay on the device, are shown as such, and are sent when you're back
- **On the desktop**: the same Orbyt as a Windows app
- **Help**: a tour, a searchable guide and a list of shortcuts, one press of `?` away

## Run it

You need Node 24.

```sh
npm install
npm run dev        # http://localhost:5173
```

Nothing else is needed. The command starts its own Postgres and sign-in server on your machine and never contacts Neon. Data is kept in `.orbyt-local`; delete that folder to start again. Emails, such as password reset links and codes, are printed in the terminal.

To use a Neon **development** branch instead, fill in `.env.local` as shown in [.env.example](.env.example), migrate it, and run with `ORBYT_DEV_DB=neon`. Any database not marked as a development one is refused.

## Check it

| Command | What it does |
| --- | --- |
| `npm run typecheck` | TypeScript, including the server's JSDoc types |
| `npm run lint` | oxlint |
| `npm test` | Unit and API tests, on a real Postgres and a real sign-in server in memory |
| `npm run test:e2e` | Browser tests against the production build |
| `npm run build` | Production build. Needs `VITE_NEON_AUTH_URL` |
| `npm run desktop:dev` | The desktop app on top of the local server. Needs Rust. See [docs/DESKTOP.md](docs/DESKTOP.md) |

For the browser tests, the installed Chrome is used; in CI, Playwright's own browser is. CI runs all of these on every pull request and never deploys.

## How it is built

A React single-page app and a small Node server in one process, with Neon Postgres and Neon Auth. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for going live, and [docs/DESKTOP.md](docs/DESKTOP.md) for the desktop app and its releases.
