import { HttpError, Router, createRateLimiter, describeError, newRequestId, readBody, readJson, sendJson, toErrorResponse } from './lib/http.js';
import { workspaceRoutes } from './routes/workspace.js';
import { pageRoutes } from './routes/pages.js';
import { itemRoutes } from './routes/items.js';
import { modeRoutes } from './routes/modes.js';
import { sharingRoutes } from './routes/sharing.js';
import { recipeRoutes } from './routes/recipes.js';
import { connectionRoutes } from './routes/connections.js';
import { createCalendarFetcher, createSender } from './lib/outbound.js';
import { operationOf, rememberOperation, wasCarriedOut } from './lib/operations.js';
import { createHolidays } from './services/holidays.js';
import { createReleases } from './services/releases.js';
import { TOKEN, calendarFeed, readPayload, receiveHook } from './services/connections.js';
import { readLinkedPage } from './services/sharing.js';

/**
 * Where the desktop app's own files come from on Windows. (macOS and Linux use tauri://localhost, which Neon Auth refuses.) Its requests are answered across origins.
 * They carry a token and never a cookie, so another program that uses the same names gains nothing.
 */
export const DESKTOP_ORIGINS = ['https://tauri.localhost'];
const DESKTOP_HEADERS = {
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Operation-Id, X-Operation-Again',
  'Access-Control-Max-Age': '7200',
};

/**
 * Builds the API request handler.
 *
 * @param {object} deps
 * @param {import('./lib/db.js').Db} deps.db
 * @param {(req: import('node:http').IncomingMessage) => Promise<import('./lib/auth.js').AuthUser>} deps.authenticate
 * @param {ReturnType<typeof import('./lib/http.js').createLogger>} deps.logger
 * @param {{ wake: () => void }} [deps.scheduler]
 * @param {() => Date} [deps.now]
 * @param {ReturnType<typeof createSender>} [deps.send] Posts to other websites.
 * @param {ReturnType<typeof createHolidays>} [deps.holidays] Reads the holidays of a country.
 * @param {ReturnType<typeof createReleases>} [deps.releases] Finds the newest desktop app.
 * @param {{ perUser?: number, perClient?: number, perHook?: number }} [deps.limits] Requests per minute.
 */
export function createApi({ db, authenticate, logger, scheduler, now = () => new Date(), send = createSender(), holidays = createHolidays({ fetchCalendar: createCalendarFetcher(), onProblem: (err) => logger.warn('holidays could not be read', describeError(err)) }), releases = createReleases({ onProblem: (err) => logger.warn('releases could not be read', describeError(err)) }), limits = {} }) {
  const router = new Router();
  workspaceRoutes(router, holidays);
  pageRoutes(router);
  itemRoutes(router);
  modeRoutes(router);
  sharingRoutes(router);
  recipeRoutes(router);
  connectionRoutes(router);

  const limitUser = createRateLimiter({ limit: limits.perUser ?? 300, windowMs: 60_000 });
  const limitClient = createRateLimiter({ limit: limits.perClient ?? 600, windowMs: 60_000 });
  const limitHook = createRateLimiter({ limit: limits.perHook ?? 30, windowMs: 60_000 });
  const refuse = (retryAfter) => new HttpError(429, 'rate_limited', 'Too many requests. Please wait a moment.', { retryAfter });

  /** @returns {Promise<boolean>} whether the request was for the API */
  return async function handleApi(req, res) {
    const target = new URL(req.url ?? '/', 'http://internal');
    if (target.pathname !== '/api' && !target.pathname.startsWith('/api/')) return false;

    const origin = String(req.headers.origin ?? '');
    if (DESKTOP_ORIGINS.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { ...DESKTOP_HEADERS, Vary: 'Origin' }).end();
        return true;
      }
    }

    const started = performance.now();
    const requestId = newRequestId();
    // Private addresses are keys, and a mode's name is the user's own text. Neither belongs in the logs.
    const logPath = target.pathname.replace(/^(\/api\/(?:shared|hooks|calendar|workspace\/modes)\/).*/, '$1:name').replace(/[0-9a-f-]{36}/gi, ':id');
    res.setHeader('X-Request-Id', requestId);
    let userId;
    try {
      if (target.pathname === '/api/health') {
        // Liveness only. A database outage must not make the platform restart a healthy process.
        sendJson(res, 200, { ok: true });
        return true;
      }
      if (target.pathname === '/api/ready') {
        await Promise.race([
          db.query('SELECT 1'),
          new Promise((_, reject) => setTimeout(() => reject(new HttpError(503, 'unavailable', 'Database did not answer in time.')), 3000).unref()),
        ]);
        sendJson(res, 200, { ok: true });
        return true;
      }

      // The platform's proxy appends the address it saw, so the last entry is the one to trust.
      const client = String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim() || req.socket?.remoteAddress || 'unknown';
      const waitClient = limitClient(client);
      if (waitClient) throw refuse(waitClient);

      // What works without signing in: each address is itself the key.
      const linked = /^\/api\/shared\/([^/]+)$/.exec(target.pathname);
      if (linked && req.method === 'GET') {
        res.setHeader('X-Robots-Tag', 'noindex');
        sendJson(res, 200, { ok: true, page: await readLinkedPage(db, linked[1]) });
        return true;
      }

      if (target.pathname === '/api/download' && req.method === 'GET') {
        const found = await releases();
        // Kept by the hosting platform's own cache, where there is one, so that GitHub is asked less often.
        if (found.known) res.setHeader('CDN-Cache-Control', 'max-age=300, stale-while-revalidate=3600');
        sendJson(res, 200, { ok: true, ...found });
        return true;
      }

      const hook = /^\/api\/hooks\/([^/]+)$/.exec(target.pathname);
      if (hook && req.method === 'POST') {
        const wait = TOKEN.test(hook[1]) ? limitHook(hook[1]) : null;
        if (wait) throw refuse(wait);
        await receiveHook(db, hook[1], readPayload(await readBody(req, 64 * 1024), String(req.headers['content-type'] ?? '')));
        scheduler?.wake();
        sendJson(res, 202, { ok: true });
        return true;
      }
      const calendar = /^\/api\/calendar\/([^/]+)\.ics$/.exec(target.pathname);
      if (calendar && req.method === 'GET') {
        const feed = await calendarFeed(db, calendar[1]);
        res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=300', 'X-Robots-Tag': 'noindex' }).end(feed);
        return true;
      }

      const user = await authenticate(req);
      userId = user.id;
      const waitUser = limitUser(user.id);
      if (waitUser) throw refuse(waitUser);

      const route = router.match(req.method ?? 'GET', target.pathname);
      if (!route) throw new HttpError(404, 'not_found', 'There is nothing at this address.');
      if ('allowed' in route) throw new HttpError(405, 'method_not_allowed', 'This action is not supported here.');

      const operation = operationOf(req);
      if (operation?.again && (await wasCarriedOut(db, user.id, operation.id))) {
        sendJson(res, 200, { ok: true, repeated: true });
        return true;
      }
      const result = await route.handler({
        db, user, now, scheduler, logger, send, params: route.params, query: target.searchParams, body: () => readJson(req),
      });
      // The change itself has been made, so failing to note it down must not look like a failure.
      if (operation) await rememberOperation(db, user.id, operation.id).catch((err) => logger.warn('operation was not remembered', { requestId, ...describeError(err) }));
      const { status = 200, ...data } = result;
      sendJson(res, status, { ok: true, ...data });
    } catch (err) {
      const { status, body, log } = toErrorResponse(err);
      if (log) logger.error('request failed', { requestId, method: req.method, path: logPath, userId, ...describeError(err) });
      if (res.headersSent) {
        res.destroy();
      } else {
        if (body.retryAfter) res.setHeader('Retry-After', String(body.retryAfter));
        sendJson(res, status, body);
      }
    } finally {
      const ms = Math.round(performance.now() - started);
      if (target.pathname !== '/api/health') {
        logger.info('request', { requestId, method: req.method, path: logPath, status: res.statusCode, ms });
      }
    }
    return true;
  };
}
