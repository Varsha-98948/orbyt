import { createRemoteJWKSet, errors as joseErrors, jwtVerify } from 'jose';
import { HttpError } from './http.js';

/**
 * @typedef {{ id: string, email: string, name: string, emailVerified: boolean }} AuthUser
 */

/** @param {import('node:http').IncomingMessage} req */
export function extractBearerToken(req) {
  const header = req.headers['authorization'];
  const match = typeof header === 'string' ? /^Bearer\s+(\S+)$/i.exec(header.trim()) : null;
  return match ? match[1] : null;
}

const looksLikeJwt = (token) => token.split('.').length === 3;

const unauthenticated = (code, message) => new HttpError(401, code, message);

/**
 * Verifies who is calling. Neon Auth hands the browser a short-lived signed token; its signature,
 * algorithm, issuer, audience and expiry are all checked before any claim is used. An opaque
 * session token is accepted only when it matches a live session row.
 *
 * @param {object} options
 * @param {import('./db.js').Db} options.db
 * @param {string} options.jwksUrl
 * @param {string} options.issuer
 * @param {string} [options.audience]
 * @param {any} [options.keySet] Key resolver override.
 */
export function createAuthenticator({ db, jwksUrl, issuer, audience = issuer, keySet }) {
  const keys = keySet ?? createRemoteJWKSet(new URL(jwksUrl), { timeoutDuration: 5000, cooldownDuration: 10_000 });

  /** @param {string} token @returns {Promise<string>} verified user id */
  async function verifyJwt(token) {
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer,
        audience,
        algorithms: ['EdDSA'],
        clockTolerance: 5,
        requiredClaims: ['sub', 'exp'],
      });
      return String(payload.sub);
    } catch (err) {
      if (err instanceof joseErrors.JWTExpired) {
        throw unauthenticated('session_expired', 'Your session has expired. Please sign in again.');
      }
      const keysUnreachable =
        err instanceof joseErrors.JWKSTimeout ||
        !(err instanceof joseErrors.JOSEError) ||
        // jose reports a non-200 or unreadable key response with its generic code.
        err.code === 'ERR_JOSE_GENERIC';
      if (keysUnreachable) {
        throw new HttpError(503, 'auth_unavailable', 'Sign-in could not be checked right now. Please try again shortly.');
      }
      throw unauthenticated('invalid_session', 'Please sign in to continue.');
    }
  }

  // Requiring a live session makes signing out effective before the short-lived token expires.
  const USER = `SELECT u.id, u.email, u.name, COALESCE(u."emailVerified", FALSE) AS "emailVerified"
    FROM neon_auth."user" u
    WHERE COALESCE((to_jsonb(u)->>'banned')::boolean, FALSE) = FALSE`;

  /**
   * @param {import('node:http').IncomingMessage} req
   * @returns {Promise<AuthUser>}
   */
  return async function authenticate(req) {
    const token = extractBearerToken(req);
    if (!token) throw unauthenticated('not_signed_in', 'Please sign in to continue.');

    const rows = looksLikeJwt(token)
      ? await db.query(
          `${USER} AND u.id::text = $1
             AND EXISTS (SELECT 1 FROM neon_auth.session s WHERE s."userId" = u.id AND s."expiresAt" > NOW())`,
          [await verifyJwt(token)]
        )
      : await db.query(
          `${USER} AND EXISTS (SELECT 1 FROM neon_auth.session s
             WHERE s."userId" = u.id AND s.token = $1 AND s."expiresAt" > NOW())`,
          [token]
        );

    if (!rows.length) throw unauthenticated('session_expired', 'Your session has expired. Please sign in again.');
    const u = rows[0];
    return { id: u.id, email: u.email, name: u.name || u.email.split('@')[0], emailVerified: u.emailVerified === true };
  };
}
