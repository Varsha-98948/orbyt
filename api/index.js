// The same API as `npm start`, as one Vercel Function. Vercel serves the built interface itself; see vercel.json.
import { timingSafeEqual } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { loadConfig } from '../server/config.js';
import { createApi } from '../server/app.js';
import { createAuthenticator } from '../server/lib/auth.js';
import { createNeonDb } from '../server/lib/db.js';
import { createLogger, describeError, sendJson } from '../server/lib/http.js';
import { assertDatabaseReady } from '../server/lib/migrate.js';
import { createScheduler } from '../server/services/scheduler.js';

const logger = createLogger();
/** Between looks for due recipes that come along with ordinary requests. */
const LOOK_EVERY_MS = 60_000;

async function open() {
  const config = loadConfig();
  // A preview is built from any branch. It must never reach the real data.
  if (config.environment === 'production' && process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') {
    throw new Error('This is a preview, but its settings point at production.');
  }
  const db = createNeonDb(config.databaseUrl);
  await assertDatabaseReady(db, config.environment);
  // Nothing keeps running between requests here, so the scheduler never starts its timer. Each look is one full pass;
  // the database hands every occurrence to exactly one of them.
  const scheduler = createScheduler({ db, logger });
  let looked = 0;
  const look = () => {
    looked = Date.now();
    return scheduler.tick().catch((err) => logger.error('scheduled recipes could not run', describeError(err)));
  };
  const handle = createApi({
    db, logger,
    scheduler: { wake: () => waitUntil(look()) },
    authenticate: createAuthenticator({ db, jwksUrl: config.jwksUrl, issuer: config.authOrigin }),
  });
  return { handle, look, lookIfDue: () => { if (config.schedulerEnabled && Date.now() - looked > LOOK_EVERY_MS) waitUntil(look()); } };
}

let app;

const mayRunSchedule = (header) => {
  const secret = (process.env.CRON_SECRET ?? '').trim();
  const [given, wanted] = [Buffer.from(String(header ?? '')), Buffer.from(`Bearer ${secret}`)];
  return secret.length >= 16 && given.length === wanted.length && timingSafeEqual(given, wanted);
};

export default async function handler(req, res) {
  const { pathname } = new URL(req.url ?? '/', 'http://internal');
  if (pathname === '/api/health') return sendJson(res, 200, { ok: true });
  try {
    app ??= open();
    const { handle, look, lookIfDue } = await app;
    if (pathname === '/api/cron') {
      if (!mayRunSchedule(req.headers.authorization)) return sendJson(res, 401, { ok: false, code: 'not_allowed', error: 'Not allowed.' });
      return sendJson(res, 200, { ok: true, started: (await look()) ?? 0 });
    }
    if (!(await handle(req, res))) sendJson(res, 404, { ok: false, code: 'not_found', error: 'There is nothing at this address.' });
    lookIfDue();
  } catch (err) {
    // Looked at again on the next request, so a database that was only waking up does not need a new deployment.
    app = undefined;
    logger.error('could not start', describeError(err));
    if (res.headersSent) res.destroy();
    else sendJson(res, 503, { ok: false, code: 'unavailable', error: 'Orbyt is not available right now. Please try again shortly.' });
  }
}
