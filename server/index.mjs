import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigError, loadConfig } from './config.js';
import { createApi } from './app.js';
import { createAuthenticator } from './lib/auth.js';
import { createNeonDb } from './lib/db.js';
import { createLogger, describeError } from './lib/http.js';
import { assertDatabaseReady } from './lib/migrate.js';
import { createScheduler } from './services/scheduler.js';
import { createStaticHandler, securityHeaders } from './static.js';

const logger = createLogger();
const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');

async function main() {
  const config = loadConfig();
  const db = createNeonDb(config.databaseUrl);
  await assertDatabaseReady(db, config.environment);

  const serveStatic = createStaticHandler(distDir);
  const scheduler = createScheduler({ db, logger });
  const handleApi = createApi({
    db,
    logger,
    scheduler,
    authenticate: createAuthenticator({ db, jwksUrl: config.jwksUrl, issuer: config.authOrigin }),
  });
  const headers = Object.entries(securityHeaders({ authOrigin: config.authOrigin, https: config.environment === 'production' }));

  const server = http.createServer(async (req, res) => {
    for (const [name, value] of headers) res.setHeader(name, value);
    try {
      if (!(await handleApi(req, res))) await serveStatic(req, res);
    } catch (err) {
      logger.error('unhandled request error', describeError(err));
      if (res.headersSent) res.destroy();
      else res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Something went wrong.');
    }
  });
  // Longer than common proxy idle timeouts, so the proxy never reuses a connection that has just closed.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 60_000;

  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    logger.info('shutting down', { signal });
    setTimeout(() => process.exit(1), 25_000).unref();
    const closed = new Promise((resolve) => server.close(resolve));
    server.closeIdleConnections();
    await Promise.all([closed, scheduler.stop()]);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  server.on('error', (err) => {
    logger.error('server error', describeError(err));
    process.exit(1);
  });
  server.listen(config.port, config.host, () => {
    logger.info('listening', { port: config.port, environment: config.environment, scheduler: config.schedulerEnabled });
    if (config.schedulerEnabled) scheduler.start();
  });
}

process.on('unhandledRejection', (err) => logger.error('unhandled rejection', describeError(err)));

main().catch((err) => {
  logger.error('could not start', err instanceof ConfigError ? { error: err.message } : describeError(err));
  // Let open connections close first; exiting in the middle of that crashes Node on Windows.
  process.exitCode = 1;
  setTimeout(() => process.exit(1), 1000).unref();
});
