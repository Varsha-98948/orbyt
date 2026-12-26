import { neon } from '@neondatabase/serverless';

/**
 * The small database interface the app uses. Production talks to Neon over HTTP;
 * tests and local development use an in-process Postgres with the same interface.
 *
 * @typedef {{ text: string, params?: unknown[] }} Statement
 * @typedef {object} Db
 * @property {(text: string, params?: unknown[]) => Promise<any[]>} query Runs one statement.
 * @property {(statements: Statement[]) => Promise<any[][]>} transaction Runs statements in order; all or nothing.
 */

/** Raised when the database cannot be reached, as opposed to rejecting a statement. */
export class DatabaseUnavailableError extends Error {
  constructor(cause) {
    super('Database unavailable');
    this.cause = cause;
  }
}

/** SQLSTATE classes that mean "try again later" rather than "this statement is wrong". */
const UNAVAILABLE_CLASSES = new Set(['08', '53', '57', '58', 'XX']);

/** @param {any} err */
export function translateDbError(err) {
  const code = typeof err?.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code) ? err.code : null;
  if (!code || UNAVAILABLE_CLASSES.has(code.slice(0, 2))) return new DatabaseUnavailableError(err);
  return err;
}

/**
 * @param {string} databaseUrl
 * @returns {Db}
 */
export function createNeonDb(databaseUrl) {
  const sql = neon(databaseUrl);
  return {
    async query(text, params = []) {
      try {
        return await sql.query(text, params);
      } catch (err) {
        throw translateDbError(err);
      }
    },
    async transaction(statements) {
      try {
        return await sql.transaction(statements.map((s) => sql.query(s.text, s.params ?? [])));
      } catch (err) {
        throw translateDbError(err);
      }
    },
  };
}
