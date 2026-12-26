/**
 * Runtime configuration. Everything comes from the environment; nothing is searched for on disk.
 */

export class ConfigError extends Error {}

/**
 * @param {Record<string, string | undefined>} [env]
 */
export function loadConfig(env = process.env) {
  const value = (name) => (env[name] || '').trim();
  const databaseUrl = value('DATABASE_URL');
  const authBaseUrl = (value('NEON_AUTH_BASE_URL') || value('VITE_NEON_AUTH_URL')).replace(/\/+$/, '');

  const missing = [];
  if (!databaseUrl) missing.push('DATABASE_URL');
  if (!authBaseUrl) missing.push('NEON_AUTH_BASE_URL (or VITE_NEON_AUTH_URL)');
  if (missing.length) {
    throw new ConfigError(`Missing required environment variables: ${missing.join(', ')}. See .env.example.`);
  }

  let authOrigin;
  try {
    authOrigin = new URL(authBaseUrl).origin;
  } catch {
    throw new ConfigError('NEON_AUTH_BASE_URL is not a valid URL.');
  }

  return {
    databaseUrl,
    authBaseUrl,
    authOrigin,
    jwksUrl: value('NEON_AUTH_JWKS_URL') || `${authBaseUrl}/.well-known/jwks.json`,
    /** Which environment this process is meant to serve. Compared with the marker stored in the database. */
    environment: value('ORBYT_ENV') || 'development',
    port: Number.parseInt(value('PORT') || '8080', 10),
    host: value('HOST') || '0.0.0.0',
    schedulerEnabled: value('ORBYT_SCHEDULER') !== 'off',
  };
}
