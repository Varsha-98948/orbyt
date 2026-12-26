# Orbyt

One workspace for notes, tasks, deadlines and routines, with four modes (Work, Personal, Study, Projects) that each keep their own pages and home screen.

- **Pages** made of blocks, with links between pages, history, a map and a trash
- **Home** for each mode, with tasks, deadlines and pages, arranged the way you like
- **Search and commands** from anywhere with Ctrl+K (⌘K on a Mac)
- **Automations** that run when you ask or on a schedule
- **Blueprints**: reusable home and sidebar setups that can be exported and shared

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

For the browser tests, the installed Chrome is used; in CI, Playwright's own browser is. CI runs all of these on every pull request and never deploys.

## How it is built

A React single-page app and a small Node server in one process, with Neon Postgres and Neon Auth. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for going live.
