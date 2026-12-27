import http from 'node:http';
import { createApi } from '../../server/app.js';
import { createAuthenticator } from '../../server/lib/auth.js';
import { createHolidays } from '../../server/services/holidays.js';
import { startLocalStack } from '../../dev/local-stack.js';

/** Tests never ask the internet for holidays. */
const NO_HOLIDAYS = createHolidays({ fetchCalendar: async () => 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n' });

/** Starts the real API over the local stack: real Postgres, real auth server, real HTTP. */
export async function startHarness({ limits = { perUser: 1e6, perClient: 1e6 }, stack: stackOptions, wrapDb = (db) => db, scheduler, send, holidays = NO_HOLIDAYS } = {}) {
  const stack = await startLocalStack({ environment: 'test', ...stackOptions });
  const logs = [];
  const logger = {
    info: (message, fields) => logs.push({ level: 'info', message, ...fields }),
    warn: (message, fields) => logs.push({ level: 'warn', message, ...fields }),
    error: (message, fields) => logs.push({ level: 'error', message, ...fields }),
  };
  const clock = { now: null };
  const db = wrapDb(stack.db);
  const handle = createApi({
    db,
    logger,
    limits,
    scheduler,
    ...(send ? { send } : {}),
    holidays,
    now: () => clock.now ?? new Date(),
    authenticate: createAuthenticator({ db, jwksUrl: stack.jwksUrl, issuer: stack.authOrigin }),
  });
  const server = http.createServer(async (req, res) => {
    if (!(await handle(req, res))) res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const base = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;

  /** Calls the API with an explicit token (or none). */
  const call = async (token, method, path, body, headers = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: res.status, headers: res.headers, body: await res.json() };
  };

  const authRequest = (path, { body, cookie } = {}) =>
    fetch(stack.authUrl + path, {
      method: body ? 'POST' : 'GET',
      headers: { origin: 'http://localhost:5173', ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });

  let n = 0;
  /** Signs up through the real auth server and returns a client that uses the token it issues. */
  const signUp = async ({ email = `user${++n}@example.com`, name = 'Test User', bootstrap = true, verified = false, modes = true } = {}) => {
    const res = await authRequest('/sign-up/email', { body: { email, password: 'correct horse battery', name } });
    if (!res.ok) throw new Error(`sign-up failed: ${await res.text()}`);
    const { user } = await res.json();
    const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const freshToken = async () => (await authRequest('/get-session', { cookie })).headers.get('set-auth-jwt');
    if (verified) await stack.pg.query('UPDATE neon_auth."user" SET "emailVerified" = TRUE WHERE id = $1', [user.id]);
    const token = await freshToken();
    const api = (method, path, body) => call(token, method, `/api/workspace${path}`, body);
    const client = { id: user.id, email, cookie, token, freshToken, api, signOut: () => authRequest('/sign-out', { cookie, body: {} }) };
    if (bootstrap) {
      const boot = await api('GET', '/bootstrap?tz=Asia/Kolkata');
      if (boot.status !== 200) throw new Error(JSON.stringify(boot.body));
      client.boot = boot.body;
      if (modes) await addModes(stack.pg, user.id);
    }
    return client;
  };

  return {
    ...stack, stack, db, base, logs, clock, call, signUp, authRequest,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await stack.close();
    },
  };
}

/** Three more modes next to Personal, for tests that keep areas apart. */
export const addModes = (pg, userId) => pg.query(
  `INSERT INTO public.workspace_modes (user_id, name, tone, symbol, position)
   VALUES ($1, 'Work', 'indigo', 'bands', 1), ($1, 'Study', 'amber', 'ring', 2), ($1, 'Projects', 'green', 'moon', 3) ON CONFLICT DO NOTHING`,
  [userId]
);

export const block = (content, type = 'paragraph', properties = {}) => ({ id: crypto.randomUUID(), type, content, properties });
