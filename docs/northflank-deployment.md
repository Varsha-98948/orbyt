> **Out of date.** Kept for reference. Use [DEPLOYMENT.md](DEPLOYMENT.md): the region, start-up, settings and sign-in described below have changed.

# Northflank deployment

## Service settings

- Service name: `orbyt-api`
- Region: US Central (`us-central`)
- Build type: Buildpack
- Builder: `heroku/builder:24`
- Build context: repository root (`/`)
- Build command: leave the buildpack default; it runs the root `build` script (`tsc -b && vite build`).
- Start command: `node server/index.mjs`
- Public port: `8080`, HTTP
- Health check: HTTP `GET /api/health` on port `8080`

The build is required: the Node server serves both `/api/*` routes and the Vite `dist/` frontend. The backend entrypoint itself is JavaScript (`server/index.mjs` → `server/api.js`) and does not need TypeScript compilation; `tsc -b` is part of the existing frontend build. The root `package-lock.json` is tracked, so the Node buildpack can install from the existing npm lockfile. Runtime packages used by the server, including `@neondatabase/serverless`, are in `dependencies`.

## Environment variables

Set these at the indicated scope:

| Variable | Scope | Required | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | Runtime secret | Yes | Neon connection string for the database branch used by this service. Prefer the pooled connection string for the serverless driver. |
| `PORT` | Runtime | Northflank supplies this; set `8080` if configuring it explicitly | HTTP listener port. The server defaults to `8080` and binds `0.0.0.0`. |
| `VITE_NEON_AUTH_URL` | Build environment | Yes | Public Neon Auth endpoint used by the browser bundle. This is compiled into the frontend, so changing it requires a rebuild. It is an endpoint URL, not a database credential. |
| `NEON_BRANCH` | Runtime | Optional | Branch label returned by `/api/health`; the actual database branch is selected by `DATABASE_URL`. Defaults to `production`. |

`DATABASE_URL_UNPOOLED` is an optional server fallback if `DATABASE_URL` is absent, but configure `DATABASE_URL` explicitly in Northflank. Do not put database credentials in `VITE_*` variables.

The API and frontend are served from the same origin, and API calls use relative `/api/...` URLs. No backend CORS setting or frontend-origin variable is needed for this deployment. In the Neon Auth configuration, add the deployed Northflank hostname (and any custom frontend domain) to its trusted origins/domains.

## Manual verification

1. Build and deploy, then request `/api/health`; it should return HTTP 200 without requiring a database query.
2. Sign in through the deployed app, reload, and confirm the session remains active. A signed-out request to a protected `/api/workspace...` route should return 401.
3. With a test account, create a page or task, reload, and confirm it persists in Neon.
4. In browser developer tools, confirm frontend API requests target the same Northflank origin. Confirm the Neon Auth trusted-origin setting allows that hostname.
5. Use two test accounts and confirm each sees only its own workspace records. Do not use production user data for this check.

The API accepts a bearer token or supported session cookie only when its token matches an unexpired row in `neon_auth.session`. It does not trust user IDs decoded from unverified JWT claims. Protected workspace routes authenticate before accessing workspace records.
