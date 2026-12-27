# Deployment

**Status: prepared, not deployed.** Steps marked 🔒 change production or cost money, and need the owner's approval.

## Two ways to host it

| | Vercel | One Node service (Northflank) |
| --- | --- | --- |
| Cost | Free on the Hobby plan, which is for **personal, non-commercial use only** | About $5–6 a month |
| Scheduled recipes | Within about half an hour of their time, later when GitHub is busy | To the minute |
| Request limits | Counted per function instance, so looser | Counted exactly |
| Holds | [vercel.json](../vercel.json), [api/index.js](../api/index.js) | `npm start` |

Both run the same server code. Use one of them: the desktop app and shared links carry the site's address.

## Vercel

| | |
| --- | --- |
| Interface | `npm run build`, served from `dist` with the same security headers as the Node server |
| API | One function, Node 24, in Singapore (`sin1`), up to 60 seconds |
| Schedules | Looked at after ordinary requests, at most once a minute; when a recipe or a call from outside needs it; from GitHub every 30 minutes ([schedule.yml](../.github/workflows/schedule.yml)); and once a day by Vercel itself, the most that Hobby allows |

Settings, for the **Production** environment only. `VITE_NEON_AUTH_URL` may also be set for Preview: it is public, and lets a pull request show that it builds. A preview with production settings refuses to answer, so that a branch can never write to real data.

| Variable | Value |
| --- | --- |
| `VITE_NEON_AUTH_URL` | Neon Auth address of the production branch. Public. The build stops without it, or if its host is not the one in the `Content-Security-Policy` in `vercel.json` |
| `DATABASE_URL` | **Secret.** Pooled connection string, for the `orbyt_app` role |
| `ORBYT_ENV` | `production` |
| `CRON_SECRET` | **Secret**, 16 characters or more. The same value goes into the GitHub secret `CRON_SECRET` |

🔒 Connecting the repository deploys `main` at once, and every later push to it. Do that only after the steps under *Before the first launch*. If the database isn't ready the interface opens but says that Orbyt is not available.

After the first deploy, check that API answers carry an `x-vercel-id` with `sin1` in it. If not, choose Singapore under Settings → Functions.

To go back: Deployments → an earlier one → Promote to Production. Vercel checks the settings file before it runs anything, so it has to be plain JSON: a file that works them out in code is refused.

## One Node service

| | |
| --- | --- |
| Host | Northflank, one always-on service |
| Region | Singapore (`asia-southeast` in Northflank) |
| Instances | 1. A second is safe for data and schedules, but request limits are counted per instance |
| Size | `nf-compute-20` (0.2 vCPU, 512 MB). Measured: about 75 MB idle, 150 MB under load |
| Builder | Buildpack, `heroku/builder:24` |
| Build command | `npm run build` (the buildpack default) |
| Start command | `npm start` |
| Port | `8080`, HTTP, public, with HTTPS at the edge |
| Liveness check | `GET /api/health` |
| Readiness check | `GET /api/ready` |

**Why Singapore.** The Neon database is in AWS `ap-southeast-1`, Singapore. Opening the app takes four database round trips, so distance is felt on every screen. The earlier guide used US Central.

**Why Northflank.** The project is already there. It runs an always-on process, which schedules need, and it has health checks, logs, HTTPS and rollback. A Northflank project's region can't be changed, so this needs a **new project**, not a changed setting. When creating it, confirm that the region is shown as Singapore: Northflank's announcement names Singapore, but its region page says only "Asia Southeast".

**Cost.** Around $5–6 a month for this size at the prices published in late 2026, plus Neon's own plan. Check [Northflank's pricing](https://northflank.com/pricing) before creating it.

## Settings

| Variable | When | Value |
| --- | --- | --- |
| `VITE_NEON_AUTH_URL` | Build | Neon Auth address of the production branch. Public |
| `NEON_AUTH_BASE_URL` | Runtime | The same address |
| `DATABASE_URL` | Runtime, **secret** | Pooled connection string, for the `orbyt_app` role |
| `ORBYT_ENV` | Runtime | `production` |
| `PORT` | Runtime | `8080` |

Optional ones are in [.env.example](../.env.example). The server stops at start, with a clear message, if one is missing, if the database belongs to another environment, or if migrations are pending.

## Before the first launch

### 1. Rehearse on a copy (done 27 December 2026)

Results are in the [implementation report](IMPLEMENTATION_REPORT.md#rehearsal-on-neon). Repeat this if the migrations change.

```sh
neon login
neon branches create --name launch-rehearsal --parent production --no-secrets --expires-at <date, e.g. 2027-01-02T00:00:00Z>
```

A branch is a separate copy, so nothing here can touch production. `--no-secrets` keeps passwords off the screen. Put the branch's **direct** connection string in `DATABASE_URL_UNPOOLED`, then:

```sh
npm run db:migrate -- --env development --status      # changes nothing; check the host name it prints
npm run db:migrate -- --env development --relabel     # --relabel: yes, this copy may be changed
```

Point `.env.local` at the branch, run `ORBYT_DEV_DB=neon npm run dev`, sign in with a test account, and go through the checklist below.

### 2. Neon Auth settings 🔒

On the production branch:

- Add the exact site address as a trusted domain: `neon neon-auth domain add https://<site>`. Sign-in and password reset fail without it.
- Add the desktop app too: `neon neon-auth domain add https://tauri.localhost`.
- Turn off localhost: `neon neon-auth domain allow-localhost disable`.
- Set up your own email sender (SMTP). The shared one is meant for testing.
- Decide whether to require a confirmed email address. Orbyt already requires one to open a page shared by email address. **No current account has a confirmed address**, so requiring it for sign-in would affect everyone.

See Neon's [production checklist](https://neon.com/docs/auth/production-checklist).

### 3. Migrate production 🔒

```sh
neon branches create --name before-launch --parent production --no-secrets     # the way back; set no expiry
npm run db:migrate -- --env production --status
npm run db:migrate -- --env production --yes-production
```

**The backup branch is essential.** On Neon's Free plan, history goes back only 6 hours. Restoring from a branch has not been rehearsed.

In the rehearsal the first two migrations took under 3 seconds. Migrations `0003` to `0006` were rehearsed later the same day on the same copy: 2.3 seconds, and every page, block, deadline and recipe was identical afterwards. The third gives every existing user the four modes they have now, and adds the tables for sharing. The fourth adds tables for notifications, connections and calendar addresses, and allows more kinds of blocks and runs. The fifth adds sharing of a whole mode, and the sixth remembers which changes from offline devices have arrived. They keep all content. They add columns, indexes and rules, renumber blocks that share a position, and move content with an unknown mode to Personal. Do this while the old service is off: earlier versions change the schema themselves.

Then, as the owner, run `scripts/app-role.sql` (again after any migration that adds tables), give the role a password, and use it in `DATABASE_URL`:

```sql
ALTER ROLE orbyt_app LOGIN PASSWORD '…';
```

### 4. Deploy 🔒

For Vercel, see above. For Northflank:

1. Create the Northflank project in Singapore, and the service with the settings above. Turn off automatic deploys until the first check passes.
2. Deploy, and wait for `/api/ready`.
3. Go through the checklist.
4. Point the domain at the service, if there is one, and add it as a trusted domain too.
5. Delete the old `orbyt-api` service. Do not give it a `DATABASE_URL` before then.

## Checklist after every deploy

- [ ] `/api/health` and `/api/ready` answer 200
- [ ] Signed out, `/api/workspace/bootstrap` answers 401
- [ ] Sign up, sign in, reload, sign out
- [ ] Password reset email arrives and its link works
- [ ] Type on a page and leave at once; the text is there after a reload
- [ ] Search with Ctrl+K and Enter
- [ ] Change the home screen, reset it, reload
- [ ] A recipe scheduled a few minutes ahead runs once and appears in History
- [ ] Make a mode, rename it, delete it; its pages move to Personal
- [ ] Share a page with a second account by email; turn a private link on, open it signed out, turn it off
- [ ] The invited account's bell rings, and the page is under Shared
- [ ] Study with ChatGPT opens two windows, and a copied answer lands in the page
- [ ] Connect a real Discord or Slack channel and send a test
- [ ] Call a recipe's address from outside; the run appears in History
- [ ] Holidays show in the calendar (the server must be able to reach calendar.google.com)
- [ ] Follow the calendar address from a real calendar
- [ ] Each theme draws its backdrop, in dark and light
- [ ] Two test accounts can't see each other's pages
- [ ] On a phone, New page and the menu are reachable
- [ ] `/download` says that the app is coming, or offers the published version
- [ ] Go offline, add a page and write on it, go online again; it arrives once
- [ ] No errors in the service log or the browser console

## Going back

- **Code:** redeploy the previous build in Northflank. Never go back to a build from before this rewrite: those versions don't fit the migrated database.
- **Database:** restore production from the `before-launch` branch. Anything written since is lost, so prefer fixing forward with a new migration once people are using the site.
- **Schedules only:** set `ORBYT_SCHEDULER=off` and restart.

## Running it

- The service needs to reach the open internet over https, for recipes that send to other websites.
- Logs are JSON lines with a request ID, status and duration. They never contain tokens, connection strings or page text.
- On shutdown the server finishes open requests and pauses the scheduler, for up to 25 seconds.
- There is no error tracker or alerting yet. Set an alert on the readiness check.

## Known limits

- **Safari and other browsers that block third-party cookies** may ask people to sign in again after a reload, because Neon Auth is on another domain. Its cookies are marked as partitioned, which should help, but this is untested. Test it on the real address.
- Request limits are counted in memory, per instance.
- The addresses for calls and calendars use the site's own address, so they change if the site moves to another domain.
