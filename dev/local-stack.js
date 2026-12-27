// A complete local backend: Postgres running inside this process and a real Better Auth server,
// configured the way Neon Auth is. Used by `npm run dev` and by the tests. Never contacts Neon.
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { betterAuth } from 'better-auth';
import { toNodeHandler } from 'better-auth/node';
import { emailOTP, jwt } from 'better-auth/plugins';
import { PGliteDialect } from 'kysely';
import { translateDbError } from '../server/lib/db.js';
import { migrate } from '../server/lib/migrate.js';

/** @param {PGlite} pg @returns {import('../server/lib/db.js').Db} */
export function createPgliteDb(pg) {
  return {
    async query(text, params = []) {
      try {
        return (await pg.query(text, params)).rows;
      } catch (err) {
        throw translateDbError(err);
      }
    },
    async transaction(statements) {
      try {
        return await pg.transaction(async (tx) => {
          const results = [];
          for (const s of statements) results.push((await tx.query(s.text, s.params ?? [])).rows);
          return results;
        });
      } catch (err) {
        throw translateDbError(err);
      }
    },
  };
}

export const pgliteSession = (pg) => ({
  exec: (text) => pg.exec(text),
  query: async (text, params) => (await pg.query(text, params)).rows,
});

export const AUTH_PATH = '/neondb/auth';

/**
 * @param {object} [options]
 * @param {string} [options.dataDir] Keep data here; in memory when omitted.
 * @param {number} [options.authPort] 0 picks a free port.
 * @param {string} [options.environment]
 * @param {string} [options.jwtExpiry]
 * @param {boolean} [options.crossSite] Cookies that also work inside the desktop app, as Neon Auth's do.
 * @param {(message: string) => void} [options.onMail] Receives messages that Neon Auth would email.
 */
export async function startLocalStack({ dataDir, authPort = 0, environment = 'local', jwtExpiry = '15m', crossSite = false, onMail = () => {} } = {}) {
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;
  await pg.exec('CREATE SCHEMA IF NOT EXISTS neon_auth;');

  let handler = null;
  const server = http.createServer((req, res) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] ?? 'content-type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Expose-Headers', 'set-auth-jwt');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') return void res.writeHead(204).end();
    handler(req, res);
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(authPort, 'localhost', () => resolve(undefined)));
  const origin = `http://localhost:${/** @type {any} */ (server.address()).port}`;
  const authUrl = origin + AUTH_PATH;

  const mails = [];
  const mail = (kind) => async ({ user, url, token }) => {
    mails.push({ kind, to: user.email, url, token });
    onMail(`${kind} for ${user.email}: ${url}`);
  };
  const table = (name) => `neon_auth.${name}`;
  const auth = betterAuth({
    baseURL: origin,
    basePath: AUTH_PATH,
    secret: 'local-development-only-not-a-real-secret',
    trustedOrigins: ['http://localhost:*', 'http://127.0.0.1:*', 'https://tauri.localhost'],
    database: { dialect: new PGliteDialect({ pglite: pg }), type: 'postgres' },
    advanced: { database: { generateId: () => randomUUID() }, ...(crossSite ? { defaultCookieAttributes: { sameSite: 'none', secure: true } } : {}) },
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    user: { modelName: table('user'), deleteUser: { enabled: true } },
    session: { modelName: table('session') },
    account: { modelName: table('account') },
    verification: { modelName: table('verification') },
    emailAndPassword: { enabled: true, sendResetPassword: mail('Password reset') },
    emailVerification: { sendVerificationEmail: mail('Email verification') },
    plugins: [
      emailOTP({
        sendVerificationOTP: async ({ email, otp, type }) => {
          mails.push({ kind: 'Code', to: email, otp, type });
          onMail(`Code for ${email} (${type}): ${otp}`);
        },
      }),
      jwt({
        jwks: { jwksPath: '/.well-known/jwks.json', keyPairConfig: { alg: 'EdDSA', crv: 'Ed25519' } },
        jwt: { issuer: origin, audience: origin, expirationTime: jwtExpiry },
        schema: { jwks: { modelName: table('jwks') } },
      }),
    ],
  });
  await pg.exec(AUTH_SCHEMA);
  handler = toNodeHandler(auth);
  await migrate(pgliteSession(pg), { environment });

  return {
    pg,
    auth,
    authUrl,
    authOrigin: origin,
    jwksUrl: `${authUrl}/.well-known/jwks.json`,
    mails,
    db: createPgliteDb(pg),
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await pg.close();
    },
  };
}

/** The parts of Neon Auth's schema that Orbyt and Better Auth use. */
const AUTH_SCHEMA = `
CREATE TABLE IF NOT EXISTS neon_auth."user" (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  "emailVerified" BOOLEAN NOT NULL DEFAULT FALSE, image TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  role TEXT, banned BOOLEAN, "banReason" TEXT, "banExpires" TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS neon_auth.session (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), "expiresAt" TIMESTAMPTZ NOT NULL, token TEXT NOT NULL UNIQUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "ipAddress" TEXT, "userAgent" TEXT, "userId" UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS neon_auth.account (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), "accountId" TEXT NOT NULL, "providerId" TEXT NOT NULL,
  "userId" UUID NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  "accessToken" TEXT, "refreshToken" TEXT, "idToken" TEXT, "accessTokenExpiresAt" TIMESTAMPTZ, "refreshTokenExpiresAt" TIMESTAMPTZ,
  scope TEXT, password TEXT, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS neon_auth.verification (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), identifier TEXT NOT NULL, value TEXT NOT NULL, "expiresAt" TIMESTAMPTZ NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS neon_auth.jwks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(), "publicKey" TEXT NOT NULL, "privateKey" TEXT NOT NULL, alg TEXT, crv TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "expiresAt" TIMESTAMPTZ
);`;
