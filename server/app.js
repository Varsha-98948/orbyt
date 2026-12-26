import { HttpError, Router, createRateLimiter, describeError, newRequestId, readJson, sendJson, toErrorResponse } from './lib/http.js';
import { workspaceRoutes } from './routes/workspace.js';
import { pageRoutes } from './routes/pages.js';
import { itemRoutes } from './routes/items.js';
import { recipeRoutes } from './routes/recipes.js';
import { blueprintRoutes } from './routes/blueprints.js';

/**
 * Builds the API request handler.
 *
 * @param {object} deps
 * @param {import('./lib/db.js').Db} deps.db
 * @param {(req: import('node:http').IncomingMessage) => Promise<import('./lib/auth.js').AuthUser>} deps.authenticate
 * @param {ReturnType<typeof import('./lib/http.js').createLogger>} deps.logger
 * @param {{ wake: () => void }} [deps.scheduler]
 * @param {() => Date} [deps.now]
 * @param {{ perUser?: number, perClient?: number }} [deps.limits] Requests per minute.
 */
export function createApi({ db, authenticate, logger, scheduler, now = () => new Date(), limits = {} }) {
  const router = new Router();
  workspaceRoutes(router);
  pageRoutes(router);
  itemRoutes(router);
  recipeRoutes(router);
  blueprintRoutes(router);

  const limitUser = createRateLimiter({ limit: limits.perUser ?? 300, windowMs: 60_000 });
  const limitClient = createRateLimiter({ limit: limits.perClient ?? 600, windowMs: 60_000 });
  const refuse = (retryAfter) => new HttpError(429, 'rate_limited', 'Too many requests. Please wait a moment.', { retryAfter });

  /** @returns {Promise<boolean>} whether the request was for the API */
  return async function handleApi(req, res) {
    const target = new URL(req.url ?? '/', 'http://internal');
    if (target.pathname !== '/api' && !target.pathname.startsWith('/api/')) return false;

    const started = performance.now();
    const requestId = newRequestId();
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

      const user = await authenticate(req);
      userId = user.id;
      const waitUser = limitUser(user.id);
      if (waitUser) throw refuse(waitUser);

      const route = router.match(req.method ?? 'GET', target.pathname);
      if (!route) throw new HttpError(404, 'not_found', 'There is nothing at this address.');
      if ('allowed' in route) throw new HttpError(405, 'method_not_allowed', 'This action is not supported here.');

      const result = await route.handler({
        db, user, now, scheduler, logger, params: route.params, query: target.searchParams, body: () => readJson(req),
      });
      const { status = 200, ...data } = result;
      sendJson(res, status, { ok: true, ...data });
    } catch (err) {
      const { status, body, log } = toErrorResponse(err);
      if (log) logger.error('request failed', { requestId, method: req.method, path: target.pathname, userId, ...describeError(err) });
      if (res.headersSent) {
        res.destroy();
      } else {
        if (body.retryAfter) res.setHeader('Retry-After', String(body.retryAfter));
        sendJson(res, status, body);
      }
    } finally {
      const ms = Math.round(performance.now() - started);
      if (target.pathname !== '/api/health') {
        logger.info('request', { requestId, method: req.method, path: target.pathname.replace(/[0-9a-f-]{36}/gi, ':id'), status: res.statusCode, ms });
      }
    }
    return true;
  };
}
